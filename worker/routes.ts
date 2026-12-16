import {
  authenticateRequest,
  buildClearSessionCookie,
  buildSessionCookie,
  createSession,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  mapProfileRow,
  verifyCsrfProtection,
  verifyPassword,
} from './auth';
import { ensureDatabaseInitialized } from './db';
import type { Env } from './env';
import { getSupabaseAdmin, getSupabaseConfig } from './supabaseAdmin';
import {
  calculateSundayReadiness,
  calculateTaskStats,
  canRoleTransitionTaskStatus,
  canUserAssignRole,
  computeInitials,
  getEffectiveTaskStatus,
  validatePasswordStrength,
} from '../src/utils/serveflowLogic';
import type { RoleCode, TaskPriority, TaskStatus, UserProfile } from '../src/types';

function jsonResponse(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers.set(k, v);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

async function parseJsonBody<T = Record<string, any>>(request: Request): Promise<T | null> {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 8 * 1024 * 1024) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  const text = await request.text();
  if (text.length > 8 * 1024 * 1024) {
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function sanitizeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || '';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || 'attachment.bin';
}

function decodeBase64ToBytes(base64Data: string): Uint8Array {
  const rawBase64 = (base64Data.includes(',') ? base64Data.split(',')[1] : base64Data).trim();
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    throw new Error('Invalid attachment encoding.');
  }
  const binary = atob(rawBase64);
  if (binary.length > 5 * 1024 * 1024) {
    throw new Error('File exceeds the 5MB maximum upload limit.');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function saveAttachment(
  db: D1Database,
  env: Env,
  fileName: string,
  base64Data: string,
  mimeType?: string
): Promise<{ safeName: string; storageRef: string; size: number }> {
  const safeName = sanitizeFileName(fileName);
  const bytes = decodeBase64ToBytes(base64Data);
  const key = `${crypto.randomUUID()}-${safeName}`;

  if (env.UPLOADS) {
    await env.UPLOADS.put(`attachments/${key}`, bytes, {
      httpMetadata: {
        contentType: mimeType || 'application/octet-stream',
        contentDisposition: `attachment; filename="${safeName}"`,
      },
    });
    return { safeName, storageRef: `r2:attachments/${key}`, size: bytes.byteLength };
  }

  // Fallback chunked storage in D1 when R2 bucket is not bound
  const rawB64 = bytesToBase64(bytes);
  const chunkSize = 400_000;
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0, idx = 0; i < rawB64.length; i += chunkSize, idx++) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO attachment_chunks (id, storage_key, chunk_index, data_base64, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), key, idx, rawB64.slice(i, i + chunkSize), now)
    );
  }
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
  return { safeName, storageRef: `d1:${key}`, size: bytes.byteLength };
}

async function readAttachmentBytes(db: D1Database, env: Env, storageRef: string): Promise<Uint8Array | null> {
  if (storageRef.startsWith('r2:')) {
    if (!env.UPLOADS) return null;
    const obj = await env.UPLOADS.get(storageRef.slice(3));
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }
  if (storageRef.startsWith('d1:')) {
    const key = storageRef.slice(3);
    const rows = await db
      .prepare('SELECT data_base64 FROM attachment_chunks WHERE storage_key = ? ORDER BY chunk_index ASC')
      .bind(key)
      .all<{ data_base64: string }>();
    if (!rows.results || rows.results.length === 0) return null;
    const combined = rows.results.map((r) => r.data_base64).join('');
    return decodeBase64ToBytes(combined);
  }
  return null;
}

async function writeAuditLog(
  db: D1Database,
  actorId: string | null,
  action: string,
  targetType: string,
  targetId: string | null,
  details: string
) {
  await db
    .prepare(
      `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), actorId, action, targetType, targetId, details, new Date().toISOString())
    .run();
}

async function createNotification(
  db: D1Database,
  userId: string,
  title: string,
  message: string,
  category: string,
  linkTab: string,
  referenceId: string | null = null
) {
  await db
    .prepare(
      `INSERT INTO notifications (id, user_id, title, message, category, link_tab, reference_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    )
    .bind(crypto.randomUUID(), userId, title, message, category, linkTab, referenceId, new Date().toISOString())
    .run();
}

async function getBaseOrgAndDept(db: D1Database) {
  const org = await db.prepare('SELECT * FROM organizations LIMIT 1').first<Record<string, any>>();
  const dept = await db
    .prepare('SELECT * FROM departments WHERE slug = ? LIMIT 1')
    .bind('media-team')
    .first<Record<string, any>>();
  if (!org || !dept) {
    throw new Error('Base organization and Media Team department are missing.');
  }
  return { org, dept };
}

function requireRole(user: UserProfile, allowed: RoleCode[]): Response | null {
  if (!allowed.includes(user.role)) {
    return jsonResponse({ error: 'You do not have permission to perform this action.' }, 403);
  }
  return null;
}


function escapeEmailHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function sendServeFlowEmail(env: Env, to: string, subject: string, heading: string, message: string, actionLabel: string, actionUrl: string): Promise<{ sent: boolean; error?: string }> {
  if (!env.RESEND_API_KEY) return { sent: false, error: 'Email delivery is not configured.' };
  const safeUrl = escapeEmailHtml(actionUrl);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'ServeFlow <noreply@send.kostatechnologies.name.ng>',
        to: [to],
        reply_to: 'hello@kostatechnologies.name.ng',
        subject,
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:32px auto;padding:32px;border:1px solid #e5e7eb;border-radius:16px;color:#1c3029"><div style="font-size:13px;font-weight:700;letter-spacing:2px;color:#78865a">SERVEFLOW</div><h1>${escapeEmailHtml(heading)}</h1><p style="font-size:15px;line-height:1.7;color:#526158">${escapeEmailHtml(message)}</p><p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;background:#073b30;color:#fff;text-decoration:none;padding:14px 22px;border-radius:9px;font-weight:700">${escapeEmailHtml(actionLabel)}</a></p><p style="font-size:12px;color:#718177">If the button does not work, copy this link:<br>${safeUrl}</p><hr><p style="font-size:12px;color:#718177">RCCG True Vine Assembly · Media Team<br>Replies: hello@kostatechnologies.name.ng</p></div>`,
        text: `${heading}\n\n${message}\n\n${actionLabel}: ${actionUrl}`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error('Resend email failed:', response.status, detail.slice(0, 500));
      return { sent: false, error: `Email provider rejected the message (HTTP ${response.status}).` };
    }
    return { sent: true };
  } catch (error) {
    console.error('Resend email error:', error);
    return { sent: false, error: 'Email provider could not be reached.' };
  }
}

export async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // Reject cross-origin preflights without wildcard CORS
  if (method === 'OPTIONS') {
    const origin = request.headers.get('origin');
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
    if (origin) {
      try {
        if (new URL(origin).host === host) {
          return new Response(null, { status: 204 });
        }
      } catch {
        // reject invalid origin
      }
      return jsonResponse({ error: 'Cross-origin request rejected.' }, 403);
    }
    return new Response(null, { status: 204 });
  }

  if (!verifyCsrfProtection(request, env)) {
    return jsonResponse({ error: 'Invalid request origin.' }, 403);
  }

  const db = await ensureDatabaseInitialized(env);

  // Health check
  if (method === 'GET' && path === '/api/health') {
    await db.prepare('SELECT 1 as ok').first();
    return jsonResponse({
      status: 'ok',
      runtime: 'cloudflare-workers',
      environment: env.APP_ENV || 'production',
      timestamp: new Date().toISOString(),
    });
  }

  // Public auth status
  if (method === 'GET' && path === '/api/auth/status') {
    const countRow = await db.prepare('SELECT COUNT(*) as c FROM profiles').first<{ c: number }>();
    const supaCfg = getSupabaseConfig(env);
    return jsonResponse({
      needsSetup: (countRow?.c ?? 0) === 0,
      authMode: supaCfg.configured ? 'supabase' : 'local',
      supabaseConfigured: supaCfg.configured,
    });
  }

  // One-time initial Super Admin bootstrap
  if (method === 'POST' && path === '/api/auth/bootstrap') {
    const countRow = await db.prepare('SELECT COUNT(*) as c FROM profiles').first<{ c: number }>();
    if ((countRow?.c ?? 0) > 0) {
      return jsonResponse({ error: 'Initial administrator setup has already been completed.' }, 403);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { fullName, email, password, phone } = body;
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return jsonResponse({ error: 'Please enter the administrator full name.' }, 400);
    }
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return jsonResponse({ error: 'Please enter a valid email address.' }, 400);
    }
    const pwCheck = validatePasswordStrength(String(password || ''));
    if (!pwCheck.valid) {
      return jsonResponse({ error: pwCheck.error }, 400);
    }

    const { org, dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    let userId: string = crypto.randomUUID();

    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      const { data: created, error } = await supaAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: String(password),
        email_confirm: true,
        user_metadata: { full_name: fullName.trim() },
      });
      if (error || !created.user) {
        return jsonResponse({ error: error?.message || 'Failed to provision Supabase Auth user.' }, 400);
      }
      userId = created.user.id;
    }

    const pwHash = await hashPassword(String(password));
    const initials = computeInitials(fullName);

    await db.batch([
      db
        .prepare(
          `INSERT INTO profiles (
            id, organization_id, department_id, full_name, email, password_hash,
            phone, role, team_unit, is_active, must_change_password, avatar_initials,
            last_login_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUPER_ADMIN', 'Leadership', 1, 0, ?, ?, ?, ?)`
        )
        .bind(userId, org.id, dept.id, fullName.trim(), cleanEmail, pwHash, String(phone || '').trim(), initials, now, now, now),
      db
        .prepare(
          `INSERT INTO media_team_members (id, profile_id, department_id, is_hod, unit_specialty, joined_at, status)
           VALUES (?, ?, ?, 0, 'Leadership', ?, 'Active')`
        )
        .bind(crypto.randomUUID(), userId, dept.id, now),
    ]);

    await writeAuditLog(
      db,
      userId,
      'SUPER_ADMIN_BOOTSTRAP',
      'profile',
      userId,
      `Initialized ServeFlow Super Administrator account for ${fullName.trim()} (${cleanEmail}).`
    );

    const token = await createSession(db, userId, true);
    const createdRow = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(userId).first<Record<string, any>>();
    return jsonResponse(
      { success: true, user: createdRow ? mapProfileRow(createdRow) : null, token },
      201,
      { 'Set-Cookie': buildSessionCookie(request, token, true) }
    );
  }

  // Standard email + password login
  if (method === 'POST' && path === '/api/auth/login') {
    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { email, password, rememberMe } = body;
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !rawPassword) {
      return jsonResponse({ error: 'Email address and password are required.' }, 400);
    }

    const row = await db.prepare('SELECT * FROM profiles WHERE email = ?').bind(cleanEmail).first<Record<string, any>>();
    if (!row) {
      return jsonResponse({ error: 'Invalid email address or password.' }, 401);
    }
    if (!row.is_active) {
      return jsonResponse({ error: 'This account has been deactivated. Contact your Super Administrator.' }, 403);
    }

    const ok = await verifyPassword(rawPassword, row.password_hash);
    if (!ok) {
      return jsonResponse({ error: 'Invalid email address or password.' }, 401);
    }

    const now = new Date().toISOString();
    await db.prepare('UPDATE profiles SET last_login_at = ?, updated_at = ? WHERE id = ?').bind(now, now, row.id).run();

    const token = await createSession(db, row.id, Boolean(rememberMe));
    const updated = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(row.id).first<Record<string, any>>();
    return jsonResponse(
      { success: true, user: updated ? mapProfileRow(updated) : null, token },
      200,
      { 'Set-Cookie': buildSessionCookie(request, token, Boolean(rememberMe)) }
    );
  }

  // Forgot password
  if (method === 'POST' && path === '/api/auth/forgot-password') {
    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!cleanEmail) {
      return jsonResponse({ error: 'Please provide your email address.' }, 400);
    }

    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      const appUrl = env.APP_URL || url.origin;
      await supaAdmin.auth.resetPasswordForEmail(cleanEmail, appUrl ? { redirectTo: `${appUrl}/reset-password` } : undefined);
      return jsonResponse({
        success: true,
        message: 'If an active account matches that email, a password reset link has been sent.',
      });
    }

    const row = await db
      .prepare('SELECT id, email, is_active FROM profiles WHERE email = ?')
      .bind(cleanEmail)
      .first<Record<string, any>>();
    if (row && row.is_active) {
      const rawToken = generateOpaqueToken();
      const now = new Date();
      const expires = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
      await db
        .prepare(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(crypto.randomUUID(), row.id, await hashToken(rawToken), expires, now.toISOString())
        .run();

      await writeAuditLog(
        db,
        row.id,
        'PASSWORD_RESET_REQUESTED',
        'profile',
        row.id,
        `Password reset token generated for ${row.email}.`
      );
    }

    return jsonResponse({
      success: true,
      message: 'If an active account matches that email, contact your Super Administrator for your reset link or check your email.',
    });
  }

  // Verify invite or reset token metadata
  if (method === 'GET' && path === '/api/auth/token-info') {
    const token = String(url.searchParams.get('token') || '');
    const mode = String(url.searchParams.get('mode') || 'activate');
    if (!token) return jsonResponse({ error: 'Token is missing.' }, 400);

    const hashed = await hashToken(token);
    const record =
      mode === 'reset'
        ? await db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').bind(hashed).first<Record<string, any>>()
        : await db.prepare('SELECT * FROM invite_tokens WHERE token_hash = ?').bind(hashed).first<Record<string, any>>();

    if (!record || record.used_at || new Date(record.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'This link is invalid or has expired.' }, 400);
    }

    const profile = await db
      .prepare('SELECT full_name, email, role FROM profiles WHERE id = ?')
      .bind(record.user_id)
      .first<Record<string, any>>();
    if (!profile) return jsonResponse({ error: 'Account not found.' }, 404);
    return jsonResponse({ valid: true, fullName: profile.full_name, email: profile.email, role: profile.role });
  }

  // Complete invite activation or password reset
  if (method === 'POST' && path === '/api/auth/complete-token') {
    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { token, mode, newPassword } = body;
    if (!token || typeof token !== 'string') {
      return jsonResponse({ error: 'Verification token is required.' }, 400);
    }
    const pwCheck = validatePasswordStrength(String(newPassword || ''));
    if (!pwCheck.valid) {
      return jsonResponse({ error: pwCheck.error }, 400);
    }

    const hashed = await hashToken(token);
    const isReset = mode === 'reset';
    const record = isReset
      ? await db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').bind(hashed).first<Record<string, any>>()
      : await db.prepare('SELECT * FROM invite_tokens WHERE token_hash = ?').bind(hashed).first<Record<string, any>>();

    if (!record || record.used_at || new Date(record.expires_at).getTime() < Date.now()) {
      return jsonResponse({ error: 'This link is invalid or has expired.' }, 400);
    }

    const now = new Date().toISOString();
    const newHash = await hashPassword(String(newPassword));

    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      await supaAdmin.auth.admin.updateUserById(record.user_id, {
        password: String(newPassword),
        email_confirm: true,
      });
    }

    await db.batch([
      db
        .prepare('UPDATE profiles SET password_hash = ?, must_change_password = 0, is_active = 1, updated_at = ? WHERE id = ?')
        .bind(newHash, now, record.user_id),
      isReset
        ? db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').bind(now, record.id)
        : db.prepare('UPDATE invite_tokens SET used_at = ? WHERE id = ?').bind(now, record.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(record.user_id),
    ]);

    await writeAuditLog(
      db,
      record.user_id,
      isReset ? 'PASSWORD_RESET_COMPLETED' : 'ACCOUNT_ACTIVATED',
      'profile',
      record.user_id,
      isReset ? 'User completed password reset.' : 'Invited user activated their ServeFlow account.'
    );

    return jsonResponse({ success: true });
  }

  // All routes below require authentication
  const auth = await authenticateRequest(request, db, env);
  if (!auth.user) {
    return jsonResponse({ error: auth.errorMessage || 'Authentication required.' }, auth.errorStatus || 401);
  }
  const user = auth.user;

  // Logout
  if (method === 'POST' && path === '/api/auth/logout') {
    if (auth.sessionToken) {
      const tokenHash = await hashToken(auth.sessionToken);
      await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    }
    return jsonResponse({ success: true }, 200, { 'Set-Cookie': buildClearSessionCookie(request) });
  }

  // Current user
  if (method === 'GET' && path === '/api/auth/me') {
    return jsonResponse({ user });
  }

  // Change password
  if (method === 'POST' && path === '/api/auth/change-password') {
    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { currentPassword, newPassword } = body;
    const pwCheck = validatePasswordStrength(String(newPassword || ''));
    if (!pwCheck.valid) return jsonResponse({ error: pwCheck.error }, 400);

    const row = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(user.id).first<Record<string, any>>();
    if (!row || !(await verifyPassword(String(currentPassword || ''), row.password_hash))) {
      return jsonResponse({ error: 'Current password is incorrect.' }, 400);
    }

    const now = new Date().toISOString();
    const newHash = await hashPassword(String(newPassword));
    await db
      .prepare('UPDATE profiles SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
      .bind(newHash, now, row.id)
      .run();

    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      await supaAdmin.auth.admin.updateUserById(row.id, { password: String(newPassword) });
    }

    await writeAuditLog(db, row.id, 'PASSWORD_CHANGED', 'profile', row.id, `${row.full_name} updated their password.`);
    return jsonResponse({ success: true });
  }

  // Update own profile
  if (method === 'PATCH' && path === '/api/auth/profile') {
    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { fullName, phone, teamUnit } = body;
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return jsonResponse({ error: 'Full name must be at least 2 characters.' }, 400);
    }
    const now = new Date().toISOString();
    const cleanName = fullName.trim();
    const cleanPhone = String(phone || '').trim();
    const cleanUnit = String(teamUnit || user.teamUnit || 'General Media').trim();
    const initials = computeInitials(cleanName);

    await db.batch([
      db
        .prepare('UPDATE profiles SET full_name = ?, phone = ?, team_unit = ?, avatar_initials = ?, updated_at = ? WHERE id = ?')
        .bind(cleanName, cleanPhone, cleanUnit, initials, now, user.id),
      db.prepare('UPDATE media_team_members SET unit_specialty = ? WHERE profile_id = ?').bind(cleanUnit, user.id),
    ]);

    const updated = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(user.id).first<Record<string, any>>();
    return jsonResponse({ success: true, user: updated ? mapProfileRow(updated) : user });
  }

  // Role-scoped Workspace Payload
  if (method === 'GET' && path === '/api/workspace') {
    const { org, dept } = await getBaseOrgAndDept(db);
    const supaCfg = getSupabaseConfig(env);
    const settingsRow = await db.prepare('SELECT * FROM app_settings WHERE id = ?').bind('default').first<Record<string, any>>();

    const allProfileRows = (await db.prepare('SELECT * FROM profiles ORDER BY created_at ASC').all<Record<string, any>>()).results || [];
    const users = allProfileRows.map((row) => {
      const mapped = mapProfileRow(row);
      if (user.role === 'MEMBER' && mapped.id !== user.id) {
        return { ...mapped, phone: '' };
      }
      return mapped;
    });
    const userNameMap = new Map(allProfileRows.map((u) => [u.id, u.full_name]));

    const taskRows =
      user.role === 'SUPER_ADMIN' || user.role === 'HOD'
        ? (await db.prepare('SELECT * FROM department_tasks ORDER BY created_at DESC').all<Record<string, any>>()).results || []
        : (
            await db
              .prepare(
                `SELECT dt.* FROM department_tasks dt
                 INNER JOIN task_assignments ta ON ta.task_id = dt.id
                 WHERE ta.member_id = ?
                 ORDER BY dt.created_at DESC`
              )
              .bind(user.id)
              .all<Record<string, any>>()
          ).results || [];

    const [
      assignmentsRes,
      submissionsRes,
      commentsRes,
      attachmentsRes,
      activityRes,
      notificationsRes,
      weeklyReviewsRes,
      meetingsRes,
      attendeesRes,
      actionPointsRes,
      programmesRes,
      responsibilitiesRes,
      auditRes,
    ] = await Promise.all([
      db.prepare('SELECT * FROM task_assignments').all<Record<string, any>>(),
      db.prepare('SELECT * FROM task_submissions ORDER BY submitted_at DESC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM task_comments ORDER BY created_at ASC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM task_attachments ORDER BY created_at ASC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM task_activity_logs ORDER BY created_at DESC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').bind(user.id).all<Record<string, any>>(),
      user.role === 'SUPER_ADMIN' || user.role === 'HOD'
        ? db.prepare('SELECT * FROM weekly_reviews ORDER BY week_ending DESC, created_at DESC').all<Record<string, any>>()
        : Promise.resolve({ results: [] as Record<string, any>[] }),
      db.prepare('SELECT * FROM meetings ORDER BY meeting_date DESC, meeting_time DESC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM meeting_attendees').all<Record<string, any>>(),
      db.prepare('SELECT * FROM meeting_action_points ORDER BY created_at ASC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM sunday_programmes ORDER BY service_date DESC, created_at DESC').all<Record<string, any>>(),
      db.prepare('SELECT * FROM sunday_responsibilities ORDER BY created_at ASC').all<Record<string, any>>(),
      user.role === 'SUPER_ADMIN'
        ? db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200').all<Record<string, any>>()
        : Promise.resolve({ results: [] as Record<string, any>[] }),
    ]);

    const assignMap = new Map<string, Record<string, any>>();
    for (const a of assignmentsRes.results || []) {
      if (!assignMap.has(a.task_id)) assignMap.set(a.task_id, a);
    }

    const subMap = new Map<string, any[]>();
    for (const s of submissionsRes.results || []) {
      const list = subMap.get(s.task_id) || [];
      list.push({
        id: s.id,
        taskId: s.task_id,
        submittedBy: s.submitted_by,
        submittedByName: userNameMap.get(s.submitted_by) || 'Member',
        summaryNote: s.summary_note,
        deliverableUrl: s.deliverable_url,
        attachmentName: s.attachment_name,
        attachmentPath: s.attachment_path,
        reviewStatus: s.review_status,
        reviewedBy: s.reviewed_by,
        reviewedByName: s.reviewed_by ? userNameMap.get(s.reviewed_by) || 'HOD' : null,
        reviewFeedback: s.review_feedback,
        submittedAt: s.submitted_at,
        reviewedAt: s.reviewed_at,
      });
      subMap.set(s.task_id, list);
    }

    const commentMap = new Map<string, any[]>();
    for (const c of commentsRes.results || []) {
      const list = commentMap.get(c.task_id) || [];
      list.push({
        id: c.id,
        taskId: c.task_id,
        authorId: c.author_id,
        authorName: userNameMap.get(c.author_id) || 'User',
        commentType: c.comment_type,
        content: c.content,
        createdAt: c.created_at,
      });
      commentMap.set(c.task_id, list);
    }

    const attachMap = new Map<string, any[]>();
    for (const a of attachmentsRes.results || []) {
      const list = attachMap.get(a.task_id) || [];
      list.push({
        id: a.id,
        taskId: a.task_id,
        uploadedBy: a.uploaded_by,
        fileName: a.file_name,
        filePath: a.file_path,
        fileSize: a.file_size,
        mimeType: a.mime_type,
        createdAt: a.created_at,
      });
      attachMap.set(a.task_id, list);
    }

    const activityMap = new Map<string, any[]>();
    for (const l of activityRes.results || []) {
      const list = activityMap.get(l.task_id) || [];
      list.push({
        id: l.id,
        taskId: l.task_id,
        actorId: l.actor_id,
        actorName: userNameMap.get(l.actor_id) || 'User',
        action: l.action,
        previousStatus: l.previous_status,
        newStatus: l.new_status,
        details: l.details,
        createdAt: l.created_at,
      });
      activityMap.set(l.task_id, list);
    }

    const now = new Date();
    const tasks = taskRows.map((t) => {
      const assignment = assignMap.get(t.id);
      const effectiveStatus = getEffectiveTaskStatus({ status: t.status as TaskStatus, deadline: t.deadline }, now);
      return {
        id: t.id,
        organizationId: t.organization_id,
        departmentId: t.department_id,
        title: t.title,
        description: t.description,
        instructions: t.instructions,
        priority: t.priority as TaskPriority,
        status: t.status as TaskStatus,
        effectiveStatus,
        startDate: t.start_date,
        deadline: t.deadline,
        createdBy: t.created_by,
        createdByName: userNameMap.get(t.created_by) || 'HOD',
        assignedToId: assignment?.member_id || null,
        assignedToName: assignment?.member_id ? userNameMap.get(assignment.member_id) || 'Member' : null,
        isRecurring: Boolean(t.is_recurring),
        recurrencePattern: t.recurrence_pattern,
        submissions: subMap.get(t.id) || [],
        comments: commentMap.get(t.id) || [],
        attachments: attachMap.get(t.id) || [],
        activityLogs: activityMap.get(t.id) || [],
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      };
    });

    const notifications = (notificationsRes.results || []).map((n) => ({
      id: n.id,
      userId: n.user_id,
      title: n.title,
      message: n.message,
      category: n.category,
      linkTab: n.link_tab,
      referenceId: n.reference_id,
      isRead: Boolean(n.is_read),
      createdAt: n.created_at,
    }));

    const weeklyReviews = (weeklyReviewsRes.results || []).map((r) => ({
      id: r.id,
      departmentId: r.department_id,
      weekEnding: r.week_ending,
      tasksAssigned: r.tasks_assigned,
      tasksApproved: r.tasks_approved,
      tasksPending: r.tasks_pending,
      tasksOverdue: r.tasks_overdue,
      tasksRevision: r.tasks_revision,
      challengesSummary: r.challenges_summary,
      sundayFocus: r.sunday_focus,
      createdBy: r.created_by,
      createdByName: userNameMap.get(r.created_by) || 'HOD',
      createdAt: r.created_at,
    }));

    const attendeeMap = new Map<string, any[]>();
    for (const a of attendeesRes.results || []) {
      const list = attendeeMap.get(a.meeting_id) || [];
      list.push({
        id: a.id,
        meetingId: a.meeting_id,
        memberId: a.member_id,
        memberName: userNameMap.get(a.member_id) || 'Member',
        attended: Boolean(a.attended),
      });
      attendeeMap.set(a.meeting_id, list);
    }

    const apMap = new Map<string, any[]>();
    for (const ap of actionPointsRes.results || []) {
      const list = apMap.get(ap.meeting_id) || [];
      list.push({
        id: ap.id,
        meetingId: ap.meeting_id,
        description: ap.description,
        assignedTo: ap.assigned_to,
        assignedToName: ap.assigned_to ? userNameMap.get(ap.assigned_to) || 'Member' : null,
        dueDate: ap.due_date,
        convertedTaskId: ap.converted_task_id,
        isCompleted: Boolean(ap.is_completed),
        createdAt: ap.created_at,
      });
      apMap.set(ap.meeting_id, list);
    }

    const meetings = (meetingsRes.results || []).map((m) => ({
      id: m.id,
      departmentId: m.department_id,
      title: m.title,
      meetingDate: m.meeting_date,
      meetingTime: m.meeting_time,
      venue: m.venue,
      agenda: m.agenda,
      notes: m.notes,
      decisions: m.decisions,
      status: m.status,
      createdBy: m.created_by,
      attendees: attendeeMap.get(m.id) || [],
      actionPoints: apMap.get(m.id) || [],
      createdAt: m.created_at,
      updatedAt: m.updated_at,
    }));

    const respMap = new Map<string, any[]>();
    for (const r of responsibilitiesRes.results || []) {
      const list = respMap.get(r.programme_id) || [];
      list.push({
        id: r.id,
        programmeId: r.programme_id,
        title: r.title,
        category: r.category,
        assignedMemberId: r.assigned_member_id,
        assignedMemberName: r.assigned_member_id ? userNameMap.get(r.assigned_member_id) || 'Unassigned' : 'Unassigned',
        status: r.status,
        deadline: r.deadline,
        linkedTaskId: r.linked_task_id,
        createdAt: r.created_at,
      });
      respMap.set(r.programme_id, list);
    }

    const sundayProgrammes = (programmesRes.results || []).map((p) => {
      const responsibilities = respMap.get(p.id) || [];
      return {
        id: p.id,
        departmentId: p.department_id,
        serviceDate: p.service_date,
        serviceTitle: p.service_title,
        notes: p.notes,
        createdBy: p.created_by,
        responsibilities,
        readinessPercentage: calculateSundayReadiness(responsibilities),
        createdAt: p.created_at,
      };
    });

    const auditLogs = (auditRes.results || []).map((a) => ({
      id: a.id,
      actorId: a.actor_id,
      actorName: a.actor_id ? userNameMap.get(a.actor_id) || 'System' : 'System',
      action: a.action,
      targetType: a.target_type,
      targetId: a.target_id,
      details: a.details,
      createdAt: a.created_at,
    }));

    return jsonResponse({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        tagline: org.tagline,
        logoUrl: org.logo_url,
        address: org.address,
        contactEmail: org.contact_email,
        contactPhone: org.contact_phone,
        status: org.status,
        createdAt: org.created_at,
      },
      department: {
        id: dept.id,
        organizationId: dept.organization_id,
        name: dept.name,
        slug: dept.slug,
        description: dept.description,
        status: dept.status,
        createdAt: dept.created_at,
      },
      users,
      tasks,
      notifications,
      weeklyReviews,
      meetings,
      sundayProgrammes,
      auditLogs,
      settings: {
        organizationName: settingsRow?.organization_name || org.name,
        departmentName: settingsRow?.department_name || dept.name,
        allowMemberFileUploads: Boolean(settingsRow?.allow_member_file_uploads ?? 1),
        requireHodApproval: Boolean(settingsRow?.require_hod_approval ?? 1),
        fridayReviewDay: settingsRow?.friday_review_day || 'Friday',
        defaultSundayServiceTime: settingsRow?.default_sunday_service_time || '08:00',
        supabaseConfigured: supaCfg.configured,
        authMode: supaCfg.configured ? 'supabase' : 'local',
      },
    });
  }

  // Create / Invite User
  if (method === 'POST' && path === '/api/users') {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { fullName, email, phone, role, teamUnit, initialPassword } = body;
    const requestedRole = (role || 'MEMBER') as RoleCode;

    if (!['SUPER_ADMIN', 'HOD', 'MEMBER'].includes(requestedRole)) {
      return jsonResponse({ error: 'Invalid role specified.' }, 400);
    }
    if (!canUserAssignRole(user.role, requestedRole)) {
      return jsonResponse({ error: 'You are not authorised to assign that role.' }, 403);
    }

    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (cleanName.length < 2) return jsonResponse({ error: 'Full name is required.' }, 400);
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return jsonResponse({ error: 'A valid email address is required.' }, 400);
    }

    const existing = await db.prepare('SELECT id FROM profiles WHERE email = ?').bind(cleanEmail).first();
    if (existing) {
      return jsonResponse({ error: 'A user with this email address already exists.' }, 409);
    }

    let pwHash: string;
    const mustChange = 1;
    let activationToken: string | null = null;

    if (initialPassword && String(initialPassword).trim().length > 0) {
      const pwCheck = validatePasswordStrength(String(initialPassword));
      if (!pwCheck.valid) return jsonResponse({ error: pwCheck.error }, 400);
      pwHash = await hashPassword(String(initialPassword));
    } else {
      pwHash = await hashPassword(generateOpaqueToken());
      activationToken = generateOpaqueToken();
    }

    const { org, dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    let userId: string = crypto.randomUUID();

    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      if (initialPassword) {
        const { data: created, error } = await supaAdmin.auth.admin.createUser({
          email: cleanEmail,
          password: String(initialPassword),
          email_confirm: true,
          user_metadata: { full_name: cleanName },
        });
        if (error || !created.user) {
          return jsonResponse({ error: error?.message || 'Supabase user provisioning failed.' }, 400);
        }
        userId = created.user.id;
      } else {
        const { data: invited, error } = await supaAdmin.auth.admin.inviteUserByEmail(cleanEmail, {
          data: { full_name: cleanName },
        });
        if (error || !invited.user) {
          return jsonResponse({ error: error?.message || 'Supabase user invitation failed.' }, 400);
        }
        userId = invited.user.id;
      }
    }

    const cleanUnit = String(teamUnit || 'General Media').trim();
    const initials = computeInitials(cleanName);

    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT INTO profiles (
            id, organization_id, department_id, full_name, email, password_hash,
            phone, role, team_unit, is_active, must_change_password, avatar_initials,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
        )
        .bind(userId, org.id, dept.id, cleanName, cleanEmail, pwHash, String(phone || '').trim(), requestedRole, cleanUnit, mustChange, initials, now, now),
      db
        .prepare(
          `INSERT INTO media_team_members (id, profile_id, department_id, is_hod, unit_specialty, joined_at, status)
           VALUES (?, ?, ?, ?, ?, ?, 'Active')`
        )
        .bind(crypto.randomUUID(), userId, dept.id, requestedRole === 'HOD' ? 1 : 0, cleanUnit, now),
    ];

    if (activationToken) {
      const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      stmts.push(
        db
          .prepare('INSERT INTO invite_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), userId, await hashToken(activationToken), expires, now)
      );
    }

    await db.batch(stmts);

    await writeAuditLog(
      db,
      user.id,
      'USER_CREATED',
      'profile',
      userId,
      `${user.fullName} provisioned account for ${cleanName} (${cleanEmail}) with role ${requestedRole}.`
    );

    await createNotification(
      db,
      userId,
      'Welcome to ServeFlow Media Team',
      `Your ${requestedRole.replace('_', ' ')} account for RCCG True Vine Assembly Media Team is ready.`,
      'system',
      'dashboard',
      userId
    );

    const createdRow = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(userId).first<Record<string, any>>();
    const activationLink = activationToken ? `/?activate=${activationToken}` : null;
    const appUrl = (env.APP_URL || 'https://serveflow.oghenetegaumunadi.workers.dev').replace(/\/$/, '');
    const emailResult = activationLink
      ? await sendServeFlowEmail(env, cleanEmail, 'You are invited to ServeFlow', 'Welcome to ServeFlow', `Hello ${cleanName}, you have been invited to join the RCCG True Vine Assembly Media Team as ${requestedRole.replace('_', ' ')}. Activate your account and create your password using the button below. This link expires in seven days.`, 'Activate your account', `${appUrl}${activationLink}`)
      : { sent: false, error: 'An initial password was supplied; no activation email was required.' };
    return jsonResponse(
      {
        success: true,
        user: createdRow ? mapProfileRow(createdRow) : null,
        activationLink,
        emailSent: emailResult.sent,
        emailError: emailResult.sent ? null : emailResult.error,
      },
      201
    );
  }

  // Update User
  const userPatchMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if (method === 'PATCH' && userPatchMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const targetId = decodeURIComponent(userPatchMatch[1]);
    const target = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(targetId).first<Record<string, any>>();
    if (!target) return jsonResponse({ error: 'User not found.' }, 404);

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { fullName, phone, teamUnit, role, isActive } = body;

    if (user.role !== 'SUPER_ADMIN') {
      if (target.role !== 'MEMBER' || role !== undefined || isActive !== undefined) {
        return jsonResponse({ error: 'Only a Super Administrator can change roles or account status.' }, 403);
      }
    }

    if (targetId === user.id && isActive === false) {
      return jsonResponse({ error: 'You cannot deactivate your own active administrator account.' }, 400);
    }

    const nextRole = role && ['SUPER_ADMIN', 'HOD', 'MEMBER'].includes(role) ? role : target.role;
    const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : target.is_active;
    const nextName = typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim() : target.full_name;
    const nextPhone = typeof phone === 'string' ? phone.trim() : target.phone;
    const nextUnit = typeof teamUnit === 'string' && teamUnit.trim() ? teamUnit.trim() : target.team_unit;
    const now = new Date().toISOString();

    const stmts: D1PreparedStatement[] = [
      db
        .prepare(
          `UPDATE profiles
           SET full_name = ?, phone = ?, team_unit = ?, role = ?, is_active = ?, avatar_initials = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextName, nextPhone, nextUnit, nextRole, nextActive, computeInitials(nextName), now, targetId),
      db
        .prepare('UPDATE media_team_members SET is_hod = ?, unit_specialty = ?, status = ? WHERE profile_id = ?')
        .bind(nextRole === 'HOD' ? 1 : 0, nextUnit, nextActive ? 'Active' : 'Inactive', targetId),
    ];

    if (!nextActive) {
      stmts.push(db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId));
    }
    await db.batch(stmts);

    await writeAuditLog(
      db,
      user.id,
      'USER_UPDATED',
      'profile',
      targetId,
      `${user.fullName} updated ${nextName} (Role: ${nextRole}, Active: ${Boolean(nextActive)}).`
    );

    const updated = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(targetId).first<Record<string, any>>();
    return jsonResponse({ success: true, user: updated ? mapProfileRow(updated) : null });
  }

  // Super Admin Reset Access Link
  const resetAccessMatch = path.match(/^\/api\/users\/([^/]+)\/reset-access$/);
  if (method === 'POST' && resetAccessMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN']);
    if (denied) return denied;

    const targetId = decodeURIComponent(resetAccessMatch[1]);
    const target = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(targetId).first<Record<string, any>>();
    if (!target) return jsonResponse({ error: 'User not found.' }, 404);

    const rawToken = generateOpaqueToken();
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    await db.batch([
      db
        .prepare('INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), target.id, await hashToken(rawToken), expires, now.toISOString()),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(target.id),
    ]);

    await writeAuditLog(
      db,
      user.id,
      'ACCESS_RESET_ISSUED',
      'profile',
      target.id,
      `${user.fullName} issued a password reset link for ${target.full_name}.`
    );

    const resetLink = `/?reset=${rawToken}`;
    const appUrl = (env.APP_URL || 'https://serveflow.oghenetegaumunadi.workers.dev').replace(/\/$/, '');
    const emailResult = await sendServeFlowEmail(env, target.email, 'Reset your ServeFlow password', 'Password reset requested', `Hello ${target.full_name}, a password reset was requested for your ServeFlow account. This secure link expires in 24 hours.`, 'Reset password', `${appUrl}${resetLink}`);
    return jsonResponse({ success: true, resetLink, emailSent: emailResult.sent, emailError: emailResult.sent ? null : emailResult.error });
  }

  // Appoint or Transfer HOD
  if (method === 'POST' && path === '/api/hod/appoint') {
    const denied = requireRole(user, ['SUPER_ADMIN']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { userId, demotePrevious } = body;

    const target = await db.prepare('SELECT * FROM profiles WHERE id = ?').bind(String(userId || '')).first<Record<string, any>>();
    if (!target || !target.is_active) {
      return jsonResponse({ error: 'Active team member not found.' }, 404);
    }

    const now = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];
    const notifyIds: string[] = [];

    if (demotePrevious) {
      const currentHods = (
        await db.prepare("SELECT id, full_name FROM profiles WHERE role = 'HOD' AND id != ?").bind(target.id).all<Record<string, any>>()
      ).results || [];
      for (const h of currentHods) {
        stmts.push(db.prepare("UPDATE profiles SET role = 'MEMBER', updated_at = ? WHERE id = ?").bind(now, h.id));
        stmts.push(db.prepare('UPDATE media_team_members SET is_hod = 0 WHERE profile_id = ?').bind(h.id));
        notifyIds.push(h.id);
      }
    }

    stmts.push(db.prepare("UPDATE profiles SET role = 'HOD', updated_at = ? WHERE id = ?").bind(now, target.id));
    stmts.push(db.prepare('UPDATE media_team_members SET is_hod = 1 WHERE profile_id = ?').bind(target.id));
    await db.batch(stmts);

    for (const prevHodId of notifyIds) {
      await createNotification(
        db,
        prevHodId,
        'Departmental Role Updated',
        'Your Media Team HOD assignment has been transitioned to a new leader.',
        'system',
        'my-dashboard'
      );
    }

    await createNotification(
      db,
      target.id,
      'Appointed Media Team HOD',
      'You have been appointed Head of Department for the Media Team.',
      'system',
      'dashboard'
    );

    await writeAuditLog(
      db,
      user.id,
      'HOD_APPOINTED',
      'profile',
      target.id,
      `${user.fullName} appointed ${target.full_name} as Media Team HOD.`
    );

    return jsonResponse({ success: true });
  }

  // Create task
  if (method === 'POST' && path === '/api/tasks') {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const {
      title,
      description,
      instructions,
      priority,
      startDate,
      deadline,
      assignedToIds,
      isRecurring,
      recurrencePattern,
      attachment,
    } = body;

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (cleanTitle.length < 3) return jsonResponse({ error: 'Task title must be at least 3 characters.' }, 400);
    if (!deadline) return jsonResponse({ error: 'Task deadline is required.' }, 400);

    const memberIds: string[] = Array.isArray(assignedToIds)
      ? assignedToIds.filter((id) => typeof id === 'string' && id.trim())
      : [];
    if (memberIds.length === 0) {
      return jsonResponse({ error: 'Please select at least one Media Team member.' }, 400);
    }

    const validPriority: TaskPriority = ['Low', 'Normal', 'High', 'Critical'].includes(priority) ? priority : 'Normal';
    const { org, dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    const cleanStart = startDate ? new Date(startDate).toISOString() : now;
    const cleanDeadline = new Date(deadline).toISOString();

    let savedAttachment: { safeName: string; storageRef: string; size: number } | null = null;
    if (attachment?.fileName && attachment?.base64Data) {
      try {
        savedAttachment = await saveAttachment(db, env, attachment.fileName, attachment.base64Data, attachment.mimeType);
      } catch (err: any) {
        return jsonResponse({ error: err.message || 'Invalid attachment.' }, 400);
      }
    }

    const createdTaskIds: string[] = [];

    for (const memberId of memberIds) {
      const member = await db
        .prepare('SELECT id, full_name, is_active FROM profiles WHERE id = ?')
        .bind(memberId)
        .first<Record<string, any>>();
      if (!member || !member.is_active) continue;

      const taskId = crypto.randomUUID();
      const stmts: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO department_tasks (
              id, organization_id, department_id, title, description, instructions,
              priority, status, start_date, deadline, created_by, is_recurring,
              recurrence_pattern, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            taskId,
            org.id,
            dept.id,
            cleanTitle,
            String(description || '').trim(),
            String(instructions || '').trim(),
            validPriority,
            cleanStart,
            cleanDeadline,
            user.id,
            isRecurring ? 1 : 0,
            recurrencePattern ? String(recurrencePattern) : null,
            now,
            now
          ),
        db
          .prepare('INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), taskId, memberId, user.id, now),
        db
          .prepare(
            `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
             VALUES (?, ?, ?, 'TASK_CREATED', NULL, 'Pending', ?, ?)`
          )
          .bind(crypto.randomUUID(), taskId, user.id, `Assigned to ${member.full_name}`, now),
      ];

      if (savedAttachment) {
        stmts.push(
          db
            .prepare(
              `INSERT INTO task_attachments (id, task_id, uploaded_by, file_name, file_path, file_size, mime_type, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              crypto.randomUUID(),
              taskId,
              user.id,
              savedAttachment.safeName,
              savedAttachment.storageRef,
              savedAttachment.size,
              attachment.mimeType || null,
              now
            )
        );
      }

      await db.batch(stmts);
      await createNotification(
        db,
        memberId,
        'New Media Team Task Assigned',
        `${user.fullName} assigned you "${cleanTitle}" (Due ${cleanDeadline.slice(0, 10)}).`,
        'task',
        'my-tasks',
        taskId
      );
      createdTaskIds.push(taskId);
    }

    if (createdTaskIds.length === 0) {
      return jsonResponse({ error: 'No active assignees were found.' }, 400);
    }

    await writeAuditLog(
      db,
      user.id,
      'TASK_CREATED',
      'department_task',
      createdTaskIds[0],
      `${user.fullName} created task "${cleanTitle}" for ${createdTaskIds.length} member(s).`
    );

    return jsonResponse({ success: true, taskIds: createdTaskIds }, 201);
  }

  // Update task details / status / reassignment
  const taskPatchMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
  if (method === 'PATCH' && taskPatchMatch) {
    const taskId = decodeURIComponent(taskPatchMatch[1]);
    const task = await db.prepare('SELECT * FROM department_tasks WHERE id = ?').bind(taskId).first<Record<string, any>>();
    if (!task) return jsonResponse({ error: 'Task not found.' }, 404);

    const assignment = await db
      .prepare('SELECT * FROM task_assignments WHERE task_id = ? LIMIT 1')
      .bind(taskId)
      .first<Record<string, any>>();
    const isAssignee = assignment?.member_id === user.id;

    if (user.role === 'MEMBER' && !isAssignee) {
      return jsonResponse({ error: 'You are not authorised to modify this task.' }, 403);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { status, title, description, instructions, priority, deadline, assignedToId } = body;
    const now = new Date().toISOString();

    if (status && status !== task.status) {
      const check = canRoleTransitionTaskStatus(user.role, task.status as TaskStatus, status as TaskStatus, isAssignee);
      if (!check.allowed) {
        return jsonResponse({ error: check.reason || 'Status transition not allowed.' }, 403);
      }

      await db.batch([
        db.prepare('UPDATE department_tasks SET status = ?, updated_at = ? WHERE id = ?').bind(status, now, taskId),
        db
          .prepare(
            `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
             VALUES (?, ?, ?, 'STATUS_CHANGED', ?, ?, ?, ?)`
          )
          .bind(crypto.randomUUID(), taskId, user.id, task.status, status, `${user.fullName} updated status to ${status}.`, now),
      ]);

      if (status === 'Cancelled' && assignment?.member_id) {
        await createNotification(
          db,
          assignment.member_id,
          'Task Cancelled',
          `Task "${task.title}" was cancelled by ${user.fullName}.`,
          'task',
          'my-tasks',
          taskId
        );
      }
    }

    if (user.role === 'SUPER_ADMIN' || user.role === 'HOD') {
      const nextTitle = typeof title === 'string' && title.trim().length >= 3 ? title.trim() : task.title;
      const nextDesc = typeof description === 'string' ? description.trim() : task.description;
      const nextInst = typeof instructions === 'string' ? instructions.trim() : task.instructions;
      const nextPriority = ['Low', 'Normal', 'High', 'Critical'].includes(priority) ? priority : task.priority;
      const nextDeadline = deadline ? new Date(deadline).toISOString() : task.deadline;

      await db
        .prepare(
          `UPDATE department_tasks
           SET title = ?, description = ?, instructions = ?, priority = ?, deadline = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(nextTitle, nextDesc, nextInst, nextPriority, nextDeadline, now, taskId)
        .run();

      if (assignedToId && assignedToId !== assignment?.member_id) {
        const newMember = await db
          .prepare('SELECT id, full_name, is_active FROM profiles WHERE id = ?')
          .bind(assignedToId)
          .first<Record<string, any>>();
        if (!newMember || !newMember.is_active) {
          return jsonResponse({ error: 'Selected assignee is not active.' }, 400);
        }

        await db.batch([
          db.prepare('DELETE FROM task_assignments WHERE task_id = ?').bind(taskId),
          db
            .prepare('INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)')
            .bind(crypto.randomUUID(), taskId, assignedToId, user.id, now),
          db
            .prepare(
              `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
               VALUES (?, ?, ?, 'TASK_REASSIGNED', ?, ?, ?, ?)`
            )
            .bind(crypto.randomUUID(), taskId, user.id, task.status, task.status, `Reassigned to ${newMember.full_name}`, now),
        ]);

        await createNotification(
          db,
          assignedToId,
          'Task Reassigned to You',
          `${user.fullName} assigned you "${nextTitle}".`,
          'task',
          'my-tasks',
          taskId
        );
      }
    }

    return jsonResponse({ success: true });
  }

  // Submit task
  const taskSubmitMatch = path.match(/^\/api\/tasks\/([^/]+)\/submit$/);
  if (method === 'POST' && taskSubmitMatch) {
    const taskId = decodeURIComponent(taskSubmitMatch[1]);
    const task = await db.prepare('SELECT * FROM department_tasks WHERE id = ?').bind(taskId).first<Record<string, any>>();
    if (!task) return jsonResponse({ error: 'Task not found.' }, 404);

    const assignment = await db
      .prepare('SELECT * FROM task_assignments WHERE task_id = ? AND member_id = ?')
      .bind(taskId, user.id)
      .first();
    if (!assignment && user.role === 'MEMBER') {
      return jsonResponse({ error: 'You can only submit tasks assigned to you.' }, 403);
    }

    const check = canRoleTransitionTaskStatus(user.role, task.status as TaskStatus, 'Submitted for Review', Boolean(assignment));
    if (!check.allowed) {
      return jsonResponse({ error: check.reason || 'Submission not allowed.' }, 403);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const { summaryNote, deliverableUrl, attachment } = body;
    const cleanNote = typeof summaryNote === 'string' ? summaryNote.trim() : '';
    if (cleanNote.length < 3) {
      return jsonResponse({ error: 'Please include a short summary of your completed work.' }, 400);
    }

    let cleanUrl: string | null = null;
    if (deliverableUrl && typeof deliverableUrl === 'string' && deliverableUrl.trim()) {
      try {
        const parsed = new URL(deliverableUrl.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return jsonResponse({ error: 'Deliverable link must start with http:// or https://.' }, 400);
        }
        cleanUrl = parsed.toString();
      } catch {
        return jsonResponse({ error: 'Please enter a valid deliverable URL.' }, 400);
      }
    }

    let attName: string | null = null;
    let attPath: string | null = null;
    const now = new Date().toISOString();
    const stmts: D1PreparedStatement[] = [];

    if (attachment?.fileName && attachment?.base64Data) {
      try {
        const saved = await saveAttachment(db, env, attachment.fileName, attachment.base64Data, attachment.mimeType);
        attName = saved.safeName;
        attPath = saved.storageRef;
        stmts.push(
          db
            .prepare(
              `INSERT INTO task_attachments (id, task_id, uploaded_by, file_name, file_path, file_size, mime_type, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(crypto.randomUUID(), taskId, user.id, saved.safeName, saved.storageRef, saved.size, attachment.mimeType || null, now)
        );
      } catch (err: any) {
        return jsonResponse({ error: err.message || 'Attachment upload failed.' }, 400);
      }
    }

    const subId = crypto.randomUUID();
    stmts.push(
      db
        .prepare(
          `INSERT INTO task_submissions (
            id, task_id, submitted_by, summary_note, deliverable_url,
            attachment_name, attachment_path, review_status, submitted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Review', ?)`
        )
        .bind(subId, taskId, user.id, cleanNote, cleanUrl, attName, attPath, now),
      db.prepare("UPDATE department_tasks SET status = 'Submitted for Review', updated_at = ? WHERE id = ?").bind(now, taskId),
      db
        .prepare(
          `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
           VALUES (?, ?, ?, 'SUBMITTED_FOR_REVIEW', ?, 'Submitted for Review', ?, ?)`
        )
        .bind(crypto.randomUUID(), taskId, user.id, task.status, `${user.fullName} submitted work for HOD review.`, now)
    );

    await db.batch(stmts);

    const reviewers =
      (
        await db
          .prepare("SELECT id FROM profiles WHERE role IN ('HOD', 'SUPER_ADMIN') AND is_active = 1 AND id != ?")
          .bind(user.id)
          .all<{ id: string }>()
      ).results || [];
    for (const r of reviewers) {
      await createNotification(
        db,
        r.id,
        'Task Submitted for Review',
        `${user.fullName} submitted "${task.title}" for approval.`,
        'review',
        'review-submissions',
        taskId
      );
    }

    return jsonResponse({ success: true, submissionId: subId }, 201);
  }

  // Review submission
  const taskReviewMatch = path.match(/^\/api\/tasks\/([^/]+)\/review$/);
  if (method === 'POST' && taskReviewMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const taskId = decodeURIComponent(taskReviewMatch[1]);
    const task = await db.prepare('SELECT * FROM department_tasks WHERE id = ?').bind(taskId).first<Record<string, any>>();
    if (!task) return jsonResponse({ error: 'Task not found.' }, 404);

    const assignment = await db
      .prepare('SELECT * FROM task_assignments WHERE task_id = ? LIMIT 1')
      .bind(taskId)
      .first<Record<string, any>>();
    const isAssignee = assignment?.member_id === user.id;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { decision, feedback } = body;

    if (!['Approved', 'Revision Required'].includes(decision)) {
      return jsonResponse({ error: 'Decision must be Approved or Revision Required.' }, 400);
    }

    const check = canRoleTransitionTaskStatus(user.role, task.status as TaskStatus, decision as TaskStatus, isAssignee);
    if (!check.allowed) {
      return jsonResponse({ error: check.reason || 'You cannot review this task.' }, 403);
    }

    const cleanFeedback = typeof feedback === 'string' ? feedback.trim() : '';
    if (decision === 'Revision Required' && cleanFeedback.length < 3) {
      return jsonResponse({ error: 'Please provide clear feedback explaining the required revisions.' }, 400);
    }

    const now = new Date().toISOString();
    const latestSub = await db
      .prepare('SELECT * FROM task_submissions WHERE task_id = ? ORDER BY submitted_at DESC LIMIT 1')
      .bind(taskId)
      .first<Record<string, any>>();

    const stmts: D1PreparedStatement[] = [];
    if (latestSub) {
      stmts.push(
        db
          .prepare('UPDATE task_submissions SET review_status = ?, reviewed_by = ?, review_feedback = ?, reviewed_at = ? WHERE id = ?')
          .bind(decision, user.id, cleanFeedback || null, now, latestSub.id)
      );
    }
    stmts.push(
      db.prepare('UPDATE department_tasks SET status = ?, updated_at = ? WHERE id = ?').bind(decision, now, taskId),
      db
        .prepare(
          `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          crypto.randomUUID(),
          taskId,
          user.id,
          decision === 'Approved' ? 'TASK_APPROVED' : 'REVISION_REQUESTED',
          task.status,
          decision,
          cleanFeedback || `${user.fullName} marked task as ${decision}.`,
          now
        )
    );
    await db.batch(stmts);

    if (assignment?.member_id) {
      await createNotification(
        db,
        assignment.member_id,
        decision === 'Approved' ? 'Task Approved' : 'Revision Requested',
        decision === 'Approved'
          ? `Your submission for "${task.title}" was approved by ${user.fullName}.`
          : `${user.fullName} requested revisions on "${task.title}": ${cleanFeedback}`,
        'review',
        decision === 'Approved' ? 'approved-tasks' : 'my-tasks',
        taskId
      );
    }

    await writeAuditLog(
      db,
      user.id,
      decision === 'Approved' ? 'TASK_APPROVED' : 'TASK_REVISION_REQUESTED',
      'department_task',
      taskId,
      `${user.fullName} reviewed "${task.title}" -> ${decision}.`
    );

    return jsonResponse({ success: true });
  }

  // Add comment or challenge
  const taskCommentMatch = path.match(/^\/api\/tasks\/([^/]+)\/comments$/);
  if (method === 'POST' && taskCommentMatch) {
    const taskId = decodeURIComponent(taskCommentMatch[1]);
    const task = await db.prepare('SELECT * FROM department_tasks WHERE id = ?').bind(taskId).first<Record<string, any>>();
    if (!task) return jsonResponse({ error: 'Task not found.' }, 404);

    const assignment = await db
      .prepare('SELECT * FROM task_assignments WHERE task_id = ? AND member_id = ?')
      .bind(taskId, user.id)
      .first();
    if (user.role === 'MEMBER' && !assignment) {
      return jsonResponse({ error: 'Not authorised to comment on this task.' }, 403);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { content, commentType } = body;
    const cleanContent = typeof content === 'string' ? content.trim() : '';
    if (!cleanContent) return jsonResponse({ error: 'Message content cannot be empty.' }, 400);

    const cleanType = commentType === 'challenge' ? 'challenge' : 'comment';
    const now = new Date().toISOString();

    await db
      .prepare('INSERT INTO task_comments (id, task_id, author_id, comment_type, content, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), taskId, user.id, cleanType, cleanContent, now)
      .run();

    if (cleanType === 'challenge') {
      const hods =
        (
          await db
            .prepare("SELECT id FROM profiles WHERE role IN ('HOD', 'SUPER_ADMIN') AND is_active = 1 AND id != ?")
            .bind(user.id)
            .all<{ id: string }>()
        ).results || [];
      for (const h of hods) {
        await createNotification(
          db,
          h.id,
          'Challenge Reported on Task',
          `${user.fullName} reported a challenge on "${task.title}": ${cleanContent}`,
          'challenge',
          'tasks',
          taskId
        );
      }
    }

    return jsonResponse({ success: true }, 201);
  }

  // Authenticated Attachment Download
  const attachmentMatch = path.match(/^\/api\/attachments\/([^/]+)$/);
  if (method === 'GET' && attachmentMatch) {
    const attId = decodeURIComponent(attachmentMatch[1]);
    const att = await db.prepare('SELECT * FROM task_attachments WHERE id = ?').bind(attId).first<Record<string, any>>();
    if (!att) return jsonResponse({ error: 'Attachment not found.' }, 404);

    if (user.role === 'MEMBER') {
      const assigned = await db
        .prepare('SELECT id FROM task_assignments WHERE task_id = ? AND member_id = ?')
        .bind(att.task_id, user.id)
        .first();
      if (!assigned) return jsonResponse({ error: 'Not authorised to download this file.' }, 403);
    }

    const bytes = await readAttachmentBytes(db, env, String(att.file_path || ''));
    if (!bytes) {
      return jsonResponse({ error: 'File no longer exists on server.' }, 404);
    }

    const safeFileName = sanitizeFileName(String(att.file_name || 'attachment.bin'));
    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  // Weekly Reviews
  if (method === 'POST' && path === '/api/weekly-reviews') {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { weekEnding, challengesSummary, sundayFocus } = body;
    if (!weekEnding) return jsonResponse({ error: 'Week ending date is required.' }, 400);

    const { dept } = await getBaseOrgAndDept(db);
    const taskRows = (
      await db.prepare('SELECT status, deadline FROM department_tasks').all<{ status: TaskStatus; deadline: string }>()
    ).results || [];
    const stats = calculateTaskStats(taskRows);
    const now = new Date().toISOString();
    const reviewId = crypto.randomUUID();

    await db
      .prepare(
        `INSERT INTO weekly_reviews (
          id, department_id, week_ending, tasks_assigned, tasks_approved,
          tasks_pending, tasks_overdue, tasks_revision, challenges_summary,
          sunday_focus, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        reviewId,
        dept.id,
        String(weekEnding),
        stats.total,
        stats.approved,
        stats.pending + stats.inProgress + stats.submittedForReview,
        stats.overdue,
        stats.revisionRequired,
        String(challengesSummary || '').trim(),
        String(sundayFocus || '').trim(),
        user.id,
        now
      )
      .run();

    await writeAuditLog(db, user.id, 'WEEKLY_REVIEW_RECORDED', 'weekly_review', reviewId, `Recorded weekly review for week ending ${weekEnding}.`);
    return jsonResponse({ success: true, id: reviewId }, 201);
  }

  // Schedule Meeting
  if (method === 'POST' && path === '/api/meetings') {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { title, meetingDate, meetingTime, venue, agenda } = body;
    if (!title || !meetingDate || !meetingTime || !venue) {
      return jsonResponse({ error: 'Title, date, time, and venue are required.' }, 400);
    }

    const { dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    const meetingId = crypto.randomUUID();

    await db
      .prepare(
        `INSERT INTO meetings (
          id, department_id, title, meeting_date, meeting_time, venue,
          agenda, notes, decisions, status, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', 'Scheduled', ?, ?, ?)`
      )
      .bind(meetingId, dept.id, title.trim(), meetingDate, meetingTime, venue.trim(), String(agenda || '').trim(), user.id, now, now)
      .run();

    const members = (await db.prepare('SELECT id FROM profiles WHERE is_active = 1').all<{ id: string }>()).results || [];
    if (members.length > 0) {
      await db.batch(
        members.map((m) =>
          db
            .prepare('INSERT INTO meeting_attendees (id, meeting_id, member_id, attended) VALUES (?, ?, ?, 0)')
            .bind(crypto.randomUUID(), meetingId, m.id)
        )
      );
      for (const m of members) {
        if (m.id !== user.id) {
          await createNotification(
            db,
            m.id,
            'Media Team Meeting Scheduled',
            `${title.trim()} on ${meetingDate} at ${meetingTime} (${venue.trim()}).`,
            'meeting',
            'meetings',
            meetingId
          );
        }
      }
    }

    await writeAuditLog(db, user.id, 'MEETING_SCHEDULED', 'meeting', meetingId, `Scheduled "${title.trim()}" on ${meetingDate}.`);
    return jsonResponse({ success: true, id: meetingId }, 201);
  }

  // Update Meeting
  const meetingPatchMatch = path.match(/^\/api\/meetings\/([^/]+)$/);
  if (method === 'PATCH' && meetingPatchMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const meetingId = decodeURIComponent(meetingPatchMatch[1]);
    const meeting = await db.prepare('SELECT * FROM meetings WHERE id = ?').bind(meetingId).first<Record<string, any>>();
    if (!meeting) return jsonResponse({ error: 'Meeting not found.' }, 404);

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { notes, decisions, status, attendedMemberIds } = body;
    const now = new Date().toISOString();
    const nextStatus = ['Scheduled', 'Completed', 'Cancelled'].includes(status) ? status : meeting.status;

    const stmts: D1PreparedStatement[] = [
      db
        .prepare('UPDATE meetings SET notes = ?, decisions = ?, status = ?, updated_at = ? WHERE id = ?')
        .bind(
          typeof notes === 'string' ? notes : meeting.notes,
          typeof decisions === 'string' ? decisions : meeting.decisions,
          nextStatus,
          now,
          meetingId
        ),
    ];

    if (Array.isArray(attendedMemberIds)) {
      const attendedSet = new Set(attendedMemberIds);
      const rows = (
        await db.prepare('SELECT id, member_id FROM meeting_attendees WHERE meeting_id = ?').bind(meetingId).all<Record<string, any>>()
      ).results || [];
      for (const r of rows) {
        stmts.push(
          db.prepare('UPDATE meeting_attendees SET attended = ? WHERE id = ?').bind(attendedSet.has(r.member_id) ? 1 : 0, r.id)
        );
      }
    }

    await db.batch(stmts);
    return jsonResponse({ success: true });
  }

  // Add Action Point
  const meetingApMatch = path.match(/^\/api\/meetings\/([^/]+)\/action-points$/);
  if (method === 'POST' && meetingApMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const meetingId = decodeURIComponent(meetingApMatch[1]);
    const meeting = await db.prepare('SELECT id FROM meetings WHERE id = ?').bind(meetingId).first();
    if (!meeting) return jsonResponse({ error: 'Meeting not found.' }, 404);

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { description, assignedTo, dueDate } = body;
    if (!description || typeof description !== 'string' || description.trim().length < 3) {
      return jsonResponse({ error: 'Action point description is required.' }, 400);
    }

    const apId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO meeting_action_points (id, meeting_id, description, assigned_to, due_date, is_completed, created_at)
         VALUES (?, ?, ?, ?, ?, 0, ?)`
      )
      .bind(apId, meetingId, description.trim(), assignedTo || null, dueDate || null, new Date().toISOString())
      .run();

    return jsonResponse({ success: true, id: apId }, 201);
  }

  // Convert Action Point to Task
  const apConvertMatch = path.match(/^\/api\/action-points\/([^/]+)\/convert-to-task$/);
  if (method === 'POST' && apConvertMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const apId = decodeURIComponent(apConvertMatch[1]);
    const ap = await db.prepare('SELECT * FROM meeting_action_points WHERE id = ?').bind(apId).first<Record<string, any>>();
    if (!ap) return jsonResponse({ error: 'Action point not found.' }, 404);
    if (ap.converted_task_id) {
      return jsonResponse({ error: 'This action point has already been converted into a task.' }, 400);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const assigneeId = body.assignedTo || ap.assigned_to;
    if (!assigneeId) {
      return jsonResponse({ error: 'Please assign a Media Team member before converting to a task.' }, 400);
    }

    const { org, dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    const taskId = crypto.randomUUID();
    const deadlineIso = ap.due_date
      ? new Date(ap.due_date).toISOString()
      : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    await db.batch([
      db
        .prepare(
          `INSERT INTO department_tasks (
            id, organization_id, department_id, title, description, instructions,
            priority, status, start_date, deadline, created_by, is_recurring, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'Converted from Media Team meeting action point.', 'Normal', 'Pending', ?, ?, ?, 0, ?, ?)`
        )
        .bind(taskId, org.id, dept.id, ap.description, 'Action point generated during Media Team review meeting.', now, deadlineIso, user.id, now, now),
      db
        .prepare('INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), taskId, assigneeId, user.id, now),
      db
        .prepare('UPDATE meeting_action_points SET converted_task_id = ?, assigned_to = ? WHERE id = ?')
        .bind(taskId, assigneeId, ap.id),
      db
        .prepare(
          `INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
           VALUES (?, ?, ?, 'CONVERTED_FROM_MEETING', NULL, 'Pending', 'Created from meeting action point.', ?)`
        )
        .bind(crypto.randomUUID(), taskId, user.id, now),
    ]);

    await createNotification(
      db,
      assigneeId,
      'Action Point Converted to Task',
      `A meeting action point "${ap.description}" was assigned to you as a task.`,
      'task',
      'my-tasks',
      taskId
    );

    return jsonResponse({ success: true, taskId }, 201);
  }

  // Create Sunday Programme
  if (method === 'POST' && path === '/api/sunday-programmes') {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { serviceDate, serviceTitle, notes } = body;
    if (!serviceDate || !serviceTitle) {
      return jsonResponse({ error: 'Service date and title are required.' }, 400);
    }

    const { dept } = await getBaseOrgAndDept(db);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    await db
      .prepare(
        `INSERT INTO sunday_programmes (id, department_id, service_date, service_title, notes, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(id, dept.id, serviceDate, serviceTitle.trim(), String(notes || '').trim(), user.id, now, now)
      .run();

    return jsonResponse({ success: true, id }, 201);
  }

  // Add Sunday Responsibility
  const sundayRespMatch = path.match(/^\/api\/sunday-programmes\/([^/]+)\/responsibilities$/);
  if (method === 'POST' && sundayRespMatch) {
    const denied = requireRole(user, ['SUPER_ADMIN', 'HOD']);
    if (denied) return denied;

    const progId = decodeURIComponent(sundayRespMatch[1]);
    const prog = await db.prepare('SELECT * FROM sunday_programmes WHERE id = ?').bind(progId).first<Record<string, any>>();
    if (!prog) return jsonResponse({ error: 'Sunday programme not found.' }, 404);

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { title, category, assignedMemberId, deadline } = body;
    if (!title || typeof title !== 'string' || title.trim().length < 2) {
      return jsonResponse({ error: 'Responsibility title is required.' }, 400);
    }

    const now = new Date().toISOString();
    const respId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO sunday_responsibilities (id, programme_id, title, category, assigned_member_id, status, deadline, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`
      )
      .bind(respId, prog.id, title.trim(), String(category || 'General Media').trim(), assignedMemberId || null, deadline || prog.service_date, now, now)
      .run();

    if (assignedMemberId) {
      await createNotification(
        db,
        assignedMemberId,
        'Sunday Service Responsibility Assigned',
        `You are assigned "${title.trim()}" for ${prog.service_title} (${prog.service_date}).`,
        'sunday',
        'sunday-preparation',
        prog.id
      );
    }

    return jsonResponse({ success: true, id: respId }, 201);
  }

  // Update Sunday Responsibility
  const respPatchMatch = path.match(/^\/api\/sunday-responsibilities\/([^/]+)$/);
  if (method === 'PATCH' && respPatchMatch) {
    const respId = decodeURIComponent(respPatchMatch[1]);
    const resp = await db.prepare('SELECT * FROM sunday_responsibilities WHERE id = ?').bind(respId).first<Record<string, any>>();
    if (!resp) return jsonResponse({ error: 'Responsibility not found.' }, 404);

    if (user.role === 'MEMBER' && resp.assigned_member_id !== user.id) {
      return jsonResponse({ error: 'You can only update Sunday responsibilities assigned to you.' }, 403);
    }

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
    const { status } = body;
    if (!['Pending', 'In Progress', 'Completed'].includes(status)) {
      return jsonResponse({ error: 'Invalid status.' }, 400);
    }

    await db
      .prepare('UPDATE sunday_responsibilities SET status = ?, updated_at = ? WHERE id = ?')
      .bind(status, new Date().toISOString(), resp.id)
      .run();
    return jsonResponse({ success: true });
  }

  // Notifications mark read
  const notifReadMatch = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (method === 'POST' && notifReadMatch) {
    const notifId = decodeURIComponent(notifReadMatch[1]);
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').bind(notifId, user.id).run();
    return jsonResponse({ success: true });
  }

  if (method === 'POST' && path === '/api/notifications/read-all') {
    await db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').bind(user.id).run();
    return jsonResponse({ success: true });
  }

  // Super Admin Settings Update
  if (method === 'PATCH' && path === '/api/settings') {
    const denied = requireRole(user, ['SUPER_ADMIN']);
    if (denied) return denied;

    const body = await parseJsonBody(request);
    if (!body) return jsonResponse({ error: 'Invalid JSON request body.' }, 400);

    const {
      organizationName,
      address,
      contactEmail,
      contactPhone,
      allowMemberFileUploads,
      requireHodApproval,
      fridayReviewDay,
      defaultSundayServiceTime,
    } = body;

    const now = new Date().toISOString();
    const { org } = await getBaseOrgAndDept(db);
    const stmts: D1PreparedStatement[] = [];

    if (organizationName) {
      stmts.push(
        db
          .prepare('UPDATE organizations SET name = ?, address = ?, contact_email = ?, contact_phone = ? WHERE id = ?')
          .bind(
            String(organizationName).trim(),
            String(address || '').trim(),
            String(contactEmail || '').trim(),
            String(contactPhone || '').trim(),
            org.id
          )
      );
    }

    stmts.push(
      db
        .prepare(
          `UPDATE app_settings
           SET organization_name = ?, allow_member_file_uploads = ?, require_hod_approval = ?,
               friday_review_day = ?, default_sunday_service_time = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .bind(
          String(organizationName || org.name).trim(),
          allowMemberFileUploads ? 1 : 0,
          requireHodApproval ? 1 : 0,
          String(fridayReviewDay || 'Friday'),
          String(defaultSundayServiceTime || '08:00'),
          now
        )
    );

    await db.batch(stmts);
    await writeAuditLog(db, user.id, 'SETTINGS_UPDATED', 'app_settings', 'default', `${user.fullName} updated ServeFlow workspace settings.`);
    return jsonResponse({ success: true });
  }

  // Unmatched /api/* routes always return JSON 404 (never fall through to SPA HTML)
  return jsonResponse({ error: 'API endpoint not found.' }, 404);
}
