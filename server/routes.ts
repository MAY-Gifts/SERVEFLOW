import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import { db, uploadsDir } from './db';
import {
  clearSessionCookie,
  createSession,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  mapProfileRow,
  requireAuth,
  requireRole,
  setSessionCookie,
  verifyCsrfProtection,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth';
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
import type { RoleCode, TaskPriority, TaskStatus } from '../src/types';

function writeAuditLog(
  actorId: string | null,
  action: string,
  targetType: string,
  targetId: string | null,
  details: string
) {
  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), actorId, action, targetType, targetId, details, new Date().toISOString());
}

function createNotification(
  userId: string,
  title: string,
  message: string,
  category: string,
  linkTab: string,
  referenceId: string | null = null
) {
  db.prepare(`
    INSERT INTO notifications (id, user_id, title, message, category, link_tab, reference_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(crypto.randomUUID(), userId, title, message, category, linkTab, referenceId, new Date().toISOString());
}

function saveBase64Attachment(fileName: string, base64Data: string): { safeName: string; storedRelPath: string; size: number } {
  const cleanBase = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  const safeName = cleanBase || 'attachment.bin';
  const rawBase64 = (base64Data.includes(',') ? base64Data.split(',')[1] : base64Data).trim();
  if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
    throw new Error('Invalid attachment encoding.');
  }
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    throw new Error('File exceeds the 5MB maximum upload limit.');
  }
  const uniqueFile = `${crypto.randomUUID()}-${safeName}`;
  const resolved = path.resolve(uploadsDir, uniqueFile);
  if (!resolved.startsWith(uploadsDir + path.sep)) {
    throw new Error('Invalid attachment path.');
  }
  fs.writeFileSync(resolved, buffer);
  return { safeName, storedRelPath: uniqueFile, size: buffer.length };
}

function getBaseOrgAndDept() {
  const org = db.prepare('SELECT * FROM organizations LIMIT 1').get() as any;
  const dept = db.prepare('SELECT * FROM departments WHERE slug = ? LIMIT 1').get('media-team') as any;
  return { org, dept };
}

export function registerApiRoutes(app: Express) {
  app.use('/api', verifyCsrfProtection);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Public auth status & bootstrap check
  app.get('/api/auth/status', (_req, res) => {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
    const supaCfg = getSupabaseConfig();
    res.json({
      needsSetup: userCount === 0,
      authMode: supaCfg.configured ? 'supabase' : 'local',
      supabaseConfigured: supaCfg.configured,
    });
  });

  // One-time initial Super Admin bootstrap (locks permanently once 1 profile exists)
  app.post('/api/auth/bootstrap', async (req, res) => {
    const userCount = (db.prepare('SELECT COUNT(*) as c FROM profiles').get() as { c: number }).c;
    if (userCount > 0) {
      return res.status(403).json({ error: 'Initial administrator setup has already been completed.' });
    }

    const { fullName, email, password, phone } = req.body || {};
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({ error: 'Please enter the administrator full name.' });
    }
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const pwCheck = validatePasswordStrength(String(password || ''));
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }

    const { org, dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    let userId: string = crypto.randomUUID();

    // If Supabase is configured, also provision in Supabase Auth
    const supaAdmin = getSupabaseAdmin();
    if (supaAdmin) {
      const { data: created, error } = await supaAdmin.auth.admin.createUser({
        email: cleanEmail,
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName.trim() },
      });
      if (error || !created.user) {
        return res.status(400).json({ error: error?.message || 'Failed to provision Supabase Auth user.' });
      }
      userId = created.user.id;
    }

    const pwHash = hashPassword(password);
    const initials = computeInitials(fullName);

    db.prepare(`
      INSERT INTO profiles (
        id, organization_id, department_id, full_name, email, password_hash,
        phone, role, team_unit, is_active, must_change_password, avatar_initials,
        last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SUPER_ADMIN', 'Leadership', 1, 0, ?, ?, ?, ?)
    `).run(userId, org.id, dept.id, fullName.trim(), cleanEmail, pwHash, String(phone || '').trim(), initials, now, now, now);

    db.prepare(`
      INSERT INTO media_team_members (id, profile_id, department_id, is_hod, unit_specialty, joined_at, status)
      VALUES (?, ?, ?, 0, 'Leadership', ?, 'Active')
    `).run(crypto.randomUUID(), userId, dept.id, now);

    writeAuditLog(
      userId,
      'SUPER_ADMIN_BOOTSTRAP',
      'profile',
      userId,
      `Initialized ServeFlow Super Administrator account for ${fullName.trim()} (${cleanEmail}).`
    );

    const token = createSession(userId, true);
    setSessionCookie(req, res, token, true);
    const createdProfile = mapProfileRow(db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId));

    return res.status(201).json({ success: true, user: createdProfile, token });
  });

  // Standard email + password login
  app.post('/api/auth/login', async (req, res) => {
    const { email, password, rememberMe } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const rawPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !rawPassword) {
      return res.status(400).json({ error: 'Email address and password are required.' });
    }

    const row = db.prepare('SELECT * FROM profiles WHERE email = ?').get(cleanEmail) as any;
    if (!row) {
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }
    if (!row.is_active) {
      return res.status(403).json({ error: 'This account has been deactivated. Contact your Super Administrator.' });
    }

    if (!verifyPassword(rawPassword, row.password_hash)) {
      return res.status(401).json({ error: 'Invalid email address or password.' });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE profiles SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);

    const token = createSession(row.id, Boolean(rememberMe));
    setSessionCookie(req, res, token, Boolean(rememberMe));

    const updated = mapProfileRow(db.prepare('SELECT * FROM profiles WHERE id = ?').get(row.id));
    return res.json({ success: true, user: updated, token });
  });

  // Logout (invalidates session in DB and clears cookie)
  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.sessionToken) {
      const tokenHash = hashToken(req.sessionToken);
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  // Get current authenticated session
  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // Forgot password request
  app.post('/api/auth/forgot-password', async (req, res) => {
    const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Please provide your email address.' });
    }

    const supaAdmin = getSupabaseAdmin();
    if (supaAdmin) {
      const appUrl = process.env.APP_URL || '';
      await supaAdmin.auth.resetPasswordForEmail(cleanEmail, appUrl ? { redirectTo: `${appUrl}/reset-password` } : undefined);
      return res.json({
        success: true,
        message: 'If an active account matches that email, a password reset link has been sent.',
      });
    }

    const row = db.prepare('SELECT id, email, is_active FROM profiles WHERE email = ?').get(cleanEmail) as any;
    if (row && row.is_active) {
      const rawToken = generateOpaqueToken();
      const now = new Date();
      const expires = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
      db.prepare(`
        INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), row.id, hashToken(rawToken), expires, now.toISOString());

      writeAuditLog(row.id, 'PASSWORD_RESET_REQUESTED', 'profile', row.id, `Password reset token generated for ${row.email}.`);
    }

    return res.json({
      success: true,
      message: 'If an active account matches that email, contact your Super Administrator for your reset link or check your email.',
    });
  });

  // Verify invite or reset token metadata
  app.get('/api/auth/token-info', (req, res) => {
    const token = String(req.query.token || '');
    const mode = String(req.query.mode || 'activate');
    if (!token) return res.status(400).json({ error: 'Token is missing.' });

    const hashed = hashToken(token);
    const record =
      mode === 'reset'
        ? (db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(hashed) as any)
        : (db.prepare('SELECT * FROM invite_tokens WHERE token_hash = ?').get(hashed) as any);
    if (!record || record.used_at || new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'This link is invalid or has expired.' });
    }

    const profile = db.prepare('SELECT full_name, email, role FROM profiles WHERE id = ?').get(record.user_id) as any;
    if (!profile) return res.status(404).json({ error: 'Account not found.' });
    return res.json({ valid: true, fullName: profile.full_name, email: profile.email, role: profile.role });
  });

  // Activate invited account OR complete password reset using token
  app.post('/api/auth/complete-token', (req, res) => {
    const { token, mode, newPassword } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'Verification token is required.' });
    }
    const pwCheck = validatePasswordStrength(String(newPassword || ''));
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }

    const hashed = hashToken(token);
    const isReset = mode === 'reset';
    const record = isReset
      ? (db.prepare('SELECT * FROM password_reset_tokens WHERE token_hash = ?').get(hashed) as any)
      : (db.prepare('SELECT * FROM invite_tokens WHERE token_hash = ?').get(hashed) as any);
    if (!record || record.used_at || new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'This link is invalid or has expired.' });
    }

    const now = new Date().toISOString();
    const newHash = hashPassword(newPassword);

    db.prepare('UPDATE profiles SET password_hash = ?, must_change_password = 0, is_active = 1, updated_at = ? WHERE id = ?').run(
      newHash,
      now,
      record.user_id
    );
    if (isReset) {
      db.prepare('UPDATE password_reset_tokens SET used_at = ? WHERE id = ?').run(now, record.id);
    } else {
      db.prepare('UPDATE invite_tokens SET used_at = ? WHERE id = ?').run(now, record.id);
    }
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(record.user_id);

    writeAuditLog(
      record.user_id,
      isReset ? 'PASSWORD_RESET_COMPLETED' : 'ACCOUNT_ACTIVATED',
      'profile',
      record.user_id,
      isReset ? 'User completed password reset.' : 'Invited user activated their ServeFlow account.'
    );

    return res.json({ success: true });
  });

  // Authenticated password change
  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res) => {
    const { currentPassword, newPassword } = req.body || {};
    const pwCheck = validatePasswordStrength(String(newPassword || ''));
    if (!pwCheck.valid) {
      return res.status(400).json({ error: pwCheck.error });
    }

    const row = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.user!.id) as any;
    if (!row || !verifyPassword(String(currentPassword || ''), row.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE profiles SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?').run(
      hashPassword(newPassword),
      now,
      row.id
    );

    writeAuditLog(row.id, 'PASSWORD_CHANGED', 'profile', row.id, `${row.full_name} updated their password.`);
    return res.json({ success: true });
  });

  // Update own profile (safe fields only — never role or isActive)
  app.patch('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const { fullName, phone, teamUnit } = req.body || {};
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    const now = new Date().toISOString();
    const cleanName = fullName.trim();
    const cleanPhone = String(phone || '').trim();
    const cleanUnit = String(teamUnit || req.user!.teamUnit || 'General Media').trim();
    const initials = computeInitials(cleanName);

    db.prepare(`
      UPDATE profiles SET full_name = ?, phone = ?, team_unit = ?, avatar_initials = ?, updated_at = ?
      WHERE id = ?
    `).run(cleanName, cleanPhone, cleanUnit, initials, now, req.user!.id);

    db.prepare('UPDATE media_team_members SET unit_specialty = ? WHERE profile_id = ?').run(cleanUnit, req.user!.id);

    const updated = mapProfileRow(db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.user!.id));
    return res.json({ success: true, user: updated });
  });

  // Role-scoped workspace payload (no leaked admin logs or private member tasks)
  app.get('/api/workspace', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    const { org, dept } = getBaseOrgAndDept();
    const supaCfg = getSupabaseConfig();
    const settingsRow = db.prepare('SELECT * FROM app_settings WHERE id = ?').get('default') as any;

    // Users list
    const allProfileRows = db.prepare('SELECT * FROM profiles ORDER BY created_at ASC').all() as any[];
    const users = allProfileRows.map((row) => {
      const mapped = mapProfileRow(row);
      if (user.role === 'MEMBER' && mapped.id !== user.id) {
        // Members see directory names/units/roles without sensitive admin flags or phone numbers if desired
        return { ...mapped, phone: '' };
      }
      return mapped;
    });
    const userNameMap = new Map(allProfileRows.map((u) => [u.id, u.full_name]));

    // Tasks query scoped by role
    let taskRows: any[] = [];
    if (user.role === 'SUPER_ADMIN' || user.role === 'HOD') {
      taskRows = db.prepare('SELECT * FROM department_tasks ORDER BY created_at DESC').all() as any[];
    } else {
      taskRows = db
        .prepare(`
          SELECT dt.* FROM department_tasks dt
          INNER JOIN task_assignments ta ON ta.task_id = dt.id
          WHERE ta.member_id = ?
          ORDER BY dt.created_at DESC
        `)
        .all(user.id) as any[];
    }

    const now = new Date();
    const tasks = taskRows.map((t) => {
      const assignment = db.prepare('SELECT * FROM task_assignments WHERE task_id = ? LIMIT 1').get(t.id) as any;
      const submissions = (
        db.prepare('SELECT * FROM task_submissions WHERE task_id = ? ORDER BY submitted_at DESC').all(t.id) as any[]
      ).map((s) => ({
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
      }));

      const comments = (
        db.prepare('SELECT * FROM task_comments WHERE task_id = ? ORDER BY created_at ASC').all(t.id) as any[]
      ).map((c) => ({
        id: c.id,
        taskId: c.task_id,
        authorId: c.author_id,
        authorName: userNameMap.get(c.author_id) || 'User',
        commentType: c.comment_type,
        content: c.content,
        createdAt: c.created_at,
      }));

      const attachments = (
        db.prepare('SELECT * FROM task_attachments WHERE task_id = ? ORDER BY created_at ASC').all(t.id) as any[]
      ).map((a) => ({
        id: a.id,
        taskId: a.task_id,
        uploadedBy: a.uploaded_by,
        fileName: a.file_name,
        filePath: a.file_path,
        fileSize: a.file_size,
        mimeType: a.mime_type,
        createdAt: a.created_at,
      }));

      const activityLogs = (
        db.prepare('SELECT * FROM task_activity_logs WHERE task_id = ? ORDER BY created_at DESC').all(t.id) as any[]
      ).map((l) => ({
        id: l.id,
        taskId: l.task_id,
        actorId: l.actor_id,
        actorName: userNameMap.get(l.actor_id) || 'User',
        action: l.action,
        previousStatus: l.previous_status,
        newStatus: l.new_status,
        details: l.details,
        createdAt: l.created_at,
      }));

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
        submissions,
        comments,
        attachments,
        activityLogs,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      };
    });

    // Own notifications only
    const notifications = (
      db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(user.id) as any[]
    ).map((n) => ({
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

    // Weekly reviews (Super Admin & HOD only)
    const weeklyReviews =
      user.role === 'SUPER_ADMIN' || user.role === 'HOD'
        ? (db.prepare('SELECT * FROM weekly_reviews ORDER BY week_ending DESC, created_at DESC').all() as any[]).map((r) => ({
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
          }))
        : [];

    // Meetings
    const meetings = (db.prepare('SELECT * FROM meetings ORDER BY meeting_date DESC, meeting_time DESC').all() as any[]).map(
      (m) => {
        const attendees = (
          db.prepare('SELECT * FROM meeting_attendees WHERE meeting_id = ?').all(m.id) as any[]
        ).map((a) => ({
          id: a.id,
          meetingId: a.meeting_id,
          memberId: a.member_id,
          memberName: userNameMap.get(a.member_id) || 'Member',
          attended: Boolean(a.attended),
        }));
        const actionPoints = (
          db.prepare('SELECT * FROM meeting_action_points WHERE meeting_id = ? ORDER BY created_at ASC').all(m.id) as any[]
        ).map((ap) => ({
          id: ap.id,
          meetingId: ap.meeting_id,
          description: ap.description,
          assignedTo: ap.assigned_to,
          assignedToName: ap.assigned_to ? userNameMap.get(ap.assigned_to) || 'Member' : null,
          dueDate: ap.due_date,
          convertedTaskId: ap.converted_task_id,
          isCompleted: Boolean(ap.is_completed),
          createdAt: ap.created_at,
        }));
        return {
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
          attendees,
          actionPoints,
          createdAt: m.created_at,
          updatedAt: m.updated_at,
        };
      }
    );

    // Sunday Programmes
    const sundayProgrammes = (
      db.prepare('SELECT * FROM sunday_programmes ORDER BY service_date DESC, created_at DESC').all() as any[]
    ).map((p) => {
      const responsibilities = (
        db.prepare('SELECT * FROM sunday_responsibilities WHERE programme_id = ? ORDER BY created_at ASC').all(p.id) as any[]
      ).map((r) => ({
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
      }));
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

    // Audit Logs (SUPER_ADMIN only)
    const auditLogs =
      user.role === 'SUPER_ADMIN'
        ? (db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200').all() as any[]).map((a) => ({
            id: a.id,
            actorId: a.actor_id,
            actorName: a.actor_id ? userNameMap.get(a.actor_id) || 'System' : 'System',
            action: a.action,
            targetType: a.target_type,
            targetId: a.target_id,
            details: a.details,
            createdAt: a.created_at,
          }))
        : [];

    res.json({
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
  });

  // Create / Invite User (SUPER_ADMIN can create any role; HOD can only add MEMBER)
  app.post('/api/users', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), async (req: AuthenticatedRequest, res) => {
    const { fullName, email, phone, role, teamUnit, initialPassword } = req.body || {};
    const requestedRole = (role || 'MEMBER') as RoleCode;

    if (!['SUPER_ADMIN', 'HOD', 'MEMBER'].includes(requestedRole)) {
      return res.status(400).json({ error: 'Invalid role specified.' });
    }
    if (!canUserAssignRole(req.user!.role, requestedRole)) {
      return res.status(403).json({ error: 'You are not authorised to assign that role.' });
    }

    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Full name is required.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    const existing = db.prepare('SELECT id FROM profiles WHERE email = ?').get(cleanEmail);
    if (existing) {
      return res.status(409).json({ error: 'A user with this email address already exists.' });
    }

    // Either validate an admin-entered temporary password OR generate a secure invite activation link
    let pwHash: string;
    let mustChange = 1;
    let activationToken: string | null = null;

    if (initialPassword && String(initialPassword).trim().length > 0) {
      const pwCheck = validatePasswordStrength(String(initialPassword));
      if (!pwCheck.valid) {
        return res.status(400).json({ error: pwCheck.error });
      }
      pwHash = hashPassword(String(initialPassword));
    } else {
      // Locked placeholder hash until user completes activation link
      pwHash = hashPassword(crypto.randomBytes(32).toString('hex'));
      activationToken = generateOpaqueToken();
    }

    const { org, dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    let userId: string = crypto.randomUUID();

    const supaAdmin = getSupabaseAdmin();
    if (supaAdmin) {
      if (initialPassword) {
        const { data: created, error } = await supaAdmin.auth.admin.createUser({
          email: cleanEmail,
          password: String(initialPassword),
          email_confirm: true,
          user_metadata: { full_name: cleanName },
        });
        if (error || !created.user) {
          return res.status(400).json({ error: error?.message || 'Supabase user provisioning failed.' });
        }
        userId = created.user.id;
      } else {
        const { data: invited, error } = await supaAdmin.auth.admin.inviteUserByEmail(cleanEmail, {
          data: { full_name: cleanName },
        });
        if (error || !invited.user) {
          return res.status(400).json({ error: error?.message || 'Supabase user invitation failed.' });
        }
        userId = invited.user.id;
      }
    }

    const cleanUnit = String(teamUnit || 'General Media').trim();
    const initials = computeInitials(cleanName);

    db.prepare(`
      INSERT INTO profiles (
        id, organization_id, department_id, full_name, email, password_hash,
        phone, role, team_unit, is_active, must_change_password, avatar_initials,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).run(
      userId,
      org.id,
      dept.id,
      cleanName,
      cleanEmail,
      pwHash,
      String(phone || '').trim(),
      requestedRole,
      cleanUnit,
      mustChange,
      initials,
      now,
      now
    );

    db.prepare(`
      INSERT INTO media_team_members (id, profile_id, department_id, is_hod, unit_specialty, joined_at, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Active')
    `).run(crypto.randomUUID(), userId, dept.id, requestedRole === 'HOD' ? 1 : 0, cleanUnit, now);

    if (activationToken) {
      const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare(`
        INSERT INTO invite_tokens (id, user_id, token_hash, expires_at, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), userId, hashToken(activationToken), expires, now);
    }

    writeAuditLog(
      req.user!.id,
      'USER_CREATED',
      'profile',
      userId,
      `${req.user!.fullName} provisioned account for ${cleanName} (${cleanEmail}) with role ${requestedRole}.`
    );

    createNotification(
      userId,
      'Welcome to ServeFlow Media Team',
      `Your ${requestedRole.replace('_', ' ')} account for RCCG True Vine Assembly Media Team is ready.`,
      'system',
      'dashboard',
      userId
    );

    return res.status(201).json({
      success: true,
      user: mapProfileRow(db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId)),
      activationLink: activationToken ? `/?activate=${activationToken}` : null,
    });
  });

  // Update user (SUPER_ADMIN only for role/active status)
  app.patch('/api/users/:id', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const targetId = req.params.id;
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(targetId) as any;
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const { fullName, phone, teamUnit, role, isActive } = req.body || {};

    if (req.user!.role !== 'SUPER_ADMIN') {
      // HOD cannot modify Super Admin, cannot change roles, cannot deactivate accounts
      if (target.role !== 'MEMBER' || role !== undefined || isActive !== undefined) {
        return res.status(403).json({ error: 'Only a Super Administrator can change roles or account status.' });
      }
    }

    if (targetId === req.user!.id && isActive === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own active administrator account.' });
    }

    const nextRole = role && ['SUPER_ADMIN', 'HOD', 'MEMBER'].includes(role) ? role : target.role;
    const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : target.is_active;
    const nextName = typeof fullName === 'string' && fullName.trim().length >= 2 ? fullName.trim() : target.full_name;
    const nextPhone = typeof phone === 'string' ? phone.trim() : target.phone;
    const nextUnit = typeof teamUnit === 'string' && teamUnit.trim() ? teamUnit.trim() : target.team_unit;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE profiles
      SET full_name = ?, phone = ?, team_unit = ?, role = ?, is_active = ?, avatar_initials = ?, updated_at = ?
      WHERE id = ?
    `).run(nextName, nextPhone, nextUnit, nextRole, nextActive, computeInitials(nextName), now, targetId);

    db.prepare('UPDATE media_team_members SET is_hod = ?, unit_specialty = ?, status = ? WHERE profile_id = ?').run(
      nextRole === 'HOD' ? 1 : 0,
      nextUnit,
      nextActive ? 'Active' : 'Inactive',
      targetId
    );

    if (!nextActive) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
    }

    writeAuditLog(
      req.user!.id,
      'USER_UPDATED',
      'profile',
      targetId,
      `${req.user!.fullName} updated ${nextName} (Role: ${nextRole}, Active: ${Boolean(nextActive)}).`
    );

    return res.json({
      success: true,
      user: mapProfileRow(db.prepare('SELECT * FROM profiles WHERE id = ?').get(targetId)),
    });
  });

  // Super Admin generates password reset link for user
  app.post('/api/users/:id/reset-access', requireAuth, requireRole(['SUPER_ADMIN']), async (req: AuthenticatedRequest, res) => {
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(req.params.id) as any;
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const rawToken = generateOpaqueToken();
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    db.prepare(`
      INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), target.id, hashToken(rawToken), expires, now.toISOString());

    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);

    writeAuditLog(
      req.user!.id,
      'ACCESS_RESET_ISSUED',
      'profile',
      target.id,
      `${req.user!.fullName} issued a password reset link for ${target.full_name}.`
    );

    return res.json({
      success: true,
      resetLink: `/?reset=${rawToken}`,
    });
  });

  // Appoint or transfer HOD (SUPER_ADMIN only)
  app.post('/api/hod/appoint', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
    const { userId, demotePrevious } = req.body || {};
    const target = db.prepare('SELECT * FROM profiles WHERE id = ?').get(String(userId || '')) as any;
    if (!target || !target.is_active) {
      return res.status(404).json({ error: 'Active team member not found.' });
    }
    const now = new Date().toISOString();

    if (demotePrevious) {
      const currentHods = db.prepare("SELECT id, full_name FROM profiles WHERE role = 'HOD' AND id != ?").all(target.id) as any[];
      for (const h of currentHods) {
        db.prepare("UPDATE profiles SET role = 'MEMBER', updated_at = ? WHERE id = ?").run(now, h.id);
        db.prepare('UPDATE media_team_members SET is_hod = 0 WHERE profile_id = ?').run(h.id);
        createNotification(
          h.id,
          'Departmental Role Updated',
          'Your Media Team HOD assignment has been transitioned to a new leader.',
          'system',
          'my-dashboard'
        );
      }
    }

    db.prepare("UPDATE profiles SET role = 'HOD', updated_at = ? WHERE id = ?").run(now, target.id);
    db.prepare('UPDATE media_team_members SET is_hod = 1 WHERE profile_id = ?').run(target.id);

    createNotification(
      target.id,
      'Appointed Media Team HOD',
      'You have been appointed Head of Department for the Media Team.',
      'system',
      'dashboard'
    );

    writeAuditLog(
      req.user!.id,
      'HOD_APPOINTED',
      'profile',
      target.id,
      `${req.user!.fullName} appointed ${target.full_name} as Media Team HOD.`
    );

    return res.json({ success: true });
  });

  // Create task (HOD or SUPER_ADMIN) — supports single or multiple assignees + reference file
  app.post('/api/tasks', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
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
    } = req.body || {};

    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (cleanTitle.length < 3) {
      return res.status(400).json({ error: 'Task title must be at least 3 characters.' });
    }
    if (!deadline) {
      return res.status(400).json({ error: 'Task deadline is required.' });
    }

    const memberIds: string[] = Array.isArray(assignedToIds)
      ? assignedToIds.filter((id) => typeof id === 'string' && id.trim())
      : [];
    if (memberIds.length === 0) {
      return res.status(400).json({ error: 'Please select at least one Media Team member.' });
    }

    const validPriority: TaskPriority = ['Low', 'Normal', 'High', 'Critical'].includes(priority) ? priority : 'Normal';
    const { org, dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    const cleanStart = startDate ? new Date(startDate).toISOString() : now;
    const cleanDeadline = new Date(deadline).toISOString();

    let savedAttachment: { safeName: string; storedRelPath: string; size: number } | null = null;
    if (attachment?.fileName && attachment?.base64Data) {
      try {
        savedAttachment = saveBase64Attachment(attachment.fileName, attachment.base64Data);
      } catch (err: any) {
        return res.status(400).json({ error: err.message || 'Invalid attachment.' });
      }
    }

    const createdTaskIds: string[] = [];

    for (const memberId of memberIds) {
      const member = db.prepare('SELECT id, full_name, is_active FROM profiles WHERE id = ?').get(memberId) as any;
      if (!member || !member.is_active) continue;

      const taskId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO department_tasks (
          id, organization_id, department_id, title, description, instructions,
          priority, status, start_date, deadline, created_by, is_recurring,
          recurrence_pattern, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        taskId,
        org.id,
        dept.id,
        cleanTitle,
        String(description || '').trim(),
        String(instructions || '').trim(),
        validPriority,
        cleanStart,
        cleanDeadline,
        req.user!.id,
        isRecurring ? 1 : 0,
        recurrencePattern ? String(recurrencePattern) : null,
        now,
        now
      );

      db.prepare(`
        INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), taskId, memberId, req.user!.id, now);

      if (savedAttachment) {
        db.prepare(`
          INSERT INTO task_attachments (id, task_id, uploaded_by, file_name, file_path, file_size, mime_type, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          crypto.randomUUID(),
          taskId,
          req.user!.id,
          savedAttachment.safeName,
          savedAttachment.storedRelPath,
          savedAttachment.size,
          attachment.mimeType || null,
          now
        );
      }

      db.prepare(`
        INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
        VALUES (?, ?, ?, 'TASK_CREATED', NULL, 'Pending', ?, ?)
      `).run(crypto.randomUUID(), taskId, req.user!.id, `Assigned to ${member.full_name}`, now);

      createNotification(
        memberId,
        'New Media Team Task Assigned',
        `${req.user!.fullName} assigned you "${cleanTitle}" (Due ${cleanDeadline.slice(0, 10)}).`,
        'task',
        'my-tasks',
        taskId
      );

      createdTaskIds.push(taskId);
    }

    if (createdTaskIds.length === 0) {
      return res.status(400).json({ error: 'No active assignees were found.' });
    }

    writeAuditLog(
      req.user!.id,
      'TASK_CREATED',
      'department_task',
      createdTaskIds[0],
      `${req.user!.fullName} created task "${cleanTitle}" for ${createdTaskIds.length} member(s).`
    );

    return res.status(201).json({ success: true, taskIds: createdTaskIds });
  });

  // Update task details, reassign, cancel, or transition status (In Progress)
  app.patch('/api/tasks/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const taskId = req.params.id;
    const task = db.prepare('SELECT * FROM department_tasks WHERE id = ?').get(taskId) as any;
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const assignment = db.prepare('SELECT * FROM task_assignments WHERE task_id = ? LIMIT 1').get(taskId) as any;
    const isAssignee = assignment?.member_id === req.user!.id;

    if (req.user!.role === 'MEMBER' && !isAssignee) {
      return res.status(403).json({ error: 'You are not authorised to modify this task.' });
    }

    const { status, title, description, instructions, priority, deadline, assignedToId } = req.body || {};
    const now = new Date().toISOString();

    if (status && status !== task.status) {
      const check = canRoleTransitionTaskStatus(req.user!.role, task.status as TaskStatus, status as TaskStatus, isAssignee);
      if (!check.allowed) {
        return res.status(403).json({ error: check.reason || 'Status transition not allowed.' });
      }

      db.prepare('UPDATE department_tasks SET status = ?, updated_at = ? WHERE id = ?').run(status, now, taskId);
      db.prepare(`
        INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
        VALUES (?, ?, ?, 'STATUS_CHANGED', ?, ?, ?, ?)
      `).run(crypto.randomUUID(), taskId, req.user!.id, task.status, status, `${req.user!.fullName} updated status to ${status}.`, now);

      if (status === 'Cancelled' && assignment?.member_id) {
        createNotification(
          assignment.member_id,
          'Task Cancelled',
          `Task "${task.title}" was cancelled by ${req.user!.fullName}.`,
          'task',
          'my-tasks',
          taskId
        );
      }
    }

    // HOD/Super Admin edits
    if (req.user!.role === 'SUPER_ADMIN' || req.user!.role === 'HOD') {
      const nextTitle = typeof title === 'string' && title.trim().length >= 3 ? title.trim() : task.title;
      const nextDesc = typeof description === 'string' ? description.trim() : task.description;
      const nextInst = typeof instructions === 'string' ? instructions.trim() : task.instructions;
      const nextPriority = ['Low', 'Normal', 'High', 'Critical'].includes(priority) ? priority : task.priority;
      const nextDeadline = deadline ? new Date(deadline).toISOString() : task.deadline;

      db.prepare(`
        UPDATE department_tasks
        SET title = ?, description = ?, instructions = ?, priority = ?, deadline = ?, updated_at = ?
        WHERE id = ?
      `).run(nextTitle, nextDesc, nextInst, nextPriority, nextDeadline, now, taskId);

      if (assignedToId && assignedToId !== assignment?.member_id) {
        const newMember = db.prepare('SELECT id, full_name, is_active FROM profiles WHERE id = ?').get(assignedToId) as any;
        if (!newMember || !newMember.is_active) {
          return res.status(400).json({ error: 'Selected assignee is not active.' });
        }
        db.prepare('DELETE FROM task_assignments WHERE task_id = ?').run(taskId);
        db.prepare(`
          INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), taskId, assignedToId, req.user!.id, now);

        db.prepare(`
          INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
          VALUES (?, ?, ?, 'TASK_REASSIGNED', ?, ?, ?, ?)
        `).run(crypto.randomUUID(), taskId, req.user!.id, task.status, task.status, `Reassigned to ${newMember.full_name}`, now);

        createNotification(
          assignedToId,
          'Task Reassigned to You',
          `${req.user!.fullName} assigned you "${nextTitle}".`,
          'task',
          'my-tasks',
          taskId
        );
      }
    }

    return res.json({ success: true });
  });

  // Member submits task for HOD review
  app.post('/api/tasks/:id/submit', requireAuth, (req: AuthenticatedRequest, res) => {
    const taskId = req.params.id;
    const task = db.prepare('SELECT * FROM department_tasks WHERE id = ?').get(taskId) as any;
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const assignment = db.prepare('SELECT * FROM task_assignments WHERE task_id = ? AND member_id = ?').get(taskId, req.user!.id) as any;
    if (!assignment && req.user!.role === 'MEMBER') {
      return res.status(403).json({ error: 'You can only submit tasks assigned to you.' });
    }

    const check = canRoleTransitionTaskStatus(req.user!.role, task.status as TaskStatus, 'Submitted for Review', Boolean(assignment));
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason || 'Submission not allowed.' });
    }

    const { summaryNote, deliverableUrl, attachment } = req.body || {};
    const cleanNote = typeof summaryNote === 'string' ? summaryNote.trim() : '';
    if (cleanNote.length < 3) {
      return res.status(400).json({ error: 'Please include a short summary of your completed work.' });
    }

    let cleanUrl: string | null = null;
    if (deliverableUrl && typeof deliverableUrl === 'string' && deliverableUrl.trim()) {
      try {
        const parsed = new URL(deliverableUrl.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return res.status(400).json({ error: 'Deliverable link must start with http:// or https://.' });
        }
        cleanUrl = parsed.toString();
      } catch {
        return res.status(400).json({ error: 'Please enter a valid deliverable URL.' });
      }
    }

    let attName: string | null = null;
    let attPath: string | null = null;
    if (attachment?.fileName && attachment?.base64Data) {
      try {
        const saved = saveBase64Attachment(attachment.fileName, attachment.base64Data);
        attName = saved.safeName;
        attPath = saved.storedRelPath;
        db.prepare(`
          INSERT INTO task_attachments (id, task_id, uploaded_by, file_name, file_path, file_size, mime_type, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), taskId, req.user!.id, saved.safeName, saved.storedRelPath, saved.size, attachment.mimeType || null, new Date().toISOString());
      } catch (err: any) {
        return res.status(400).json({ error: err.message || 'Attachment upload failed.' });
      }
    }

    const now = new Date().toISOString();
    const subId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO task_submissions (
        id, task_id, submitted_by, summary_note, deliverable_url,
        attachment_name, attachment_path, review_status, submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Review', ?)
    `).run(subId, taskId, req.user!.id, cleanNote, cleanUrl, attName, attPath, now);

    db.prepare("UPDATE department_tasks SET status = 'Submitted for Review', updated_at = ? WHERE id = ?").run(now, taskId);

    db.prepare(`
      INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
      VALUES (?, ?, ?, 'SUBMITTED_FOR_REVIEW', ?, 'Submitted for Review', ?, ?)
    `).run(crypto.randomUUID(), taskId, req.user!.id, task.status, `${req.user!.fullName} submitted work for HOD review.`, now);

    // Notify all active HODs (and task creator if different)
    const reviewers = db.prepare("SELECT id FROM profiles WHERE role IN ('HOD', 'SUPER_ADMIN') AND is_active = 1 AND id != ?").all(req.user!.id) as any[];
    for (const r of reviewers) {
      createNotification(
        r.id,
        'Task Submitted for Review',
        `${req.user!.fullName} submitted "${task.title}" for approval.`,
        'review',
        'review-submissions',
        taskId
      );
    }

    return res.status(201).json({ success: true, submissionId: subId });
  });

  // HOD / Super Admin reviews submission (Approve or Revision Required)
  app.post('/api/tasks/:id/review', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const taskId = req.params.id;
    const task = db.prepare('SELECT * FROM department_tasks WHERE id = ?').get(taskId) as any;
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const assignment = db.prepare('SELECT * FROM task_assignments WHERE task_id = ? LIMIT 1').get(taskId) as any;
    const isAssignee = assignment?.member_id === req.user!.id;

    const { decision, feedback } = req.body || {};
    if (!['Approved', 'Revision Required'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be Approved or Revision Required.' });
    }

    const check = canRoleTransitionTaskStatus(req.user!.role, task.status as TaskStatus, decision as TaskStatus, isAssignee);
    if (!check.allowed) {
      return res.status(403).json({ error: check.reason || 'You cannot review this task.' });
    }

    const cleanFeedback = typeof feedback === 'string' ? feedback.trim() : '';
    if (decision === 'Revision Required' && cleanFeedback.length < 3) {
      return res.status(400).json({ error: 'Please provide clear feedback explaining the required revisions.' });
    }

    const now = new Date().toISOString();
    const latestSub = db
      .prepare('SELECT * FROM task_submissions WHERE task_id = ? ORDER BY submitted_at DESC LIMIT 1')
      .get(taskId) as any;

    if (latestSub) {
      db.prepare(`
        UPDATE task_submissions
        SET review_status = ?, reviewed_by = ?, review_feedback = ?, reviewed_at = ?
        WHERE id = ?
      `).run(decision, req.user!.id, cleanFeedback || null, now, latestSub.id);
    }

    db.prepare('UPDATE department_tasks SET status = ?, updated_at = ? WHERE id = ?').run(decision, now, taskId);

    db.prepare(`
      INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      taskId,
      req.user!.id,
      decision === 'Approved' ? 'TASK_APPROVED' : 'REVISION_REQUESTED',
      task.status,
      decision,
      cleanFeedback || `${req.user!.fullName} marked task as ${decision}.`,
      now
    );

    if (assignment?.member_id) {
      createNotification(
        assignment.member_id,
        decision === 'Approved' ? 'Task Approved' : 'Revision Requested',
        decision === 'Approved'
          ? `Your submission for "${task.title}" was approved by ${req.user!.fullName}.`
          : `${req.user!.fullName} requested revisions on "${task.title}": ${cleanFeedback}`,
        'review',
        decision === 'Approved' ? 'approved-tasks' : 'my-tasks',
        taskId
      );
    }

    writeAuditLog(
      req.user!.id,
      decision === 'Approved' ? 'TASK_APPROVED' : 'TASK_REVISION_REQUESTED',
      'department_task',
      taskId,
      `${req.user!.fullName} reviewed "${task.title}" -> ${decision}.`
    );

    return res.json({ success: true });
  });

  // Add comment or report challenge on task
  app.post('/api/tasks/:id/comments', requireAuth, (req: AuthenticatedRequest, res) => {
    const taskId = req.params.id;
    const task = db.prepare('SELECT * FROM department_tasks WHERE id = ?').get(taskId) as any;
    if (!task) return res.status(404).json({ error: 'Task not found.' });

    const assignment = db.prepare('SELECT * FROM task_assignments WHERE task_id = ? AND member_id = ?').get(taskId, req.user!.id);
    if (req.user!.role === 'MEMBER' && !assignment) {
      return res.status(403).json({ error: 'Not authorised to comment on this task.' });
    }

    const { content, commentType } = req.body || {};
    const cleanContent = typeof content === 'string' ? content.trim() : '';
    if (!cleanContent) {
      return res.status(400).json({ error: 'Message content cannot be empty.' });
    }
    const cleanType = commentType === 'challenge' ? 'challenge' : 'comment';
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO task_comments (id, task_id, author_id, comment_type, content, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(crypto.randomUUID(), taskId, req.user!.id, cleanType, cleanContent, now);

    if (cleanType === 'challenge') {
      const hods = db.prepare("SELECT id FROM profiles WHERE role IN ('HOD', 'SUPER_ADMIN') AND is_active = 1 AND id != ?").all(req.user!.id) as any[];
      for (const h of hods) {
        createNotification(
          h.id,
          'Challenge Reported on Task',
          `${req.user!.fullName} reported a challenge on "${task.title}": ${cleanContent}`,
          'challenge',
          'tasks',
          taskId
        );
      }
    }

    return res.status(201).json({ success: true });
  });

  // Authenticated Attachment Download
  app.get('/api/attachments/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const att = db.prepare('SELECT * FROM task_attachments WHERE id = ?').get(req.params.id) as any;
    if (!att) return res.status(404).json({ error: 'Attachment not found.' });

    if (req.user!.role === 'MEMBER') {
      const assigned = db.prepare('SELECT id FROM task_assignments WHERE task_id = ? AND member_id = ?').get(att.task_id, req.user!.id);
      if (!assigned) {
        return res.status(403).json({ error: 'Not authorised to download this file.' });
      }
    }

    const resolved = path.resolve(uploadsDir, path.basename(att.file_path));
    if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ error: 'File no longer exists on server.' });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.download(resolved, att.file_name);
  });

  // Generate & Save Weekly Review (HOD or SUPER_ADMIN)
  app.post('/api/weekly-reviews', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const { weekEnding, challengesSummary, sundayFocus } = req.body || {};
    if (!weekEnding) {
      return res.status(400).json({ error: 'Week ending date is required.' });
    }
    const { dept } = getBaseOrgAndDept();
    const taskRows = db.prepare('SELECT status, deadline FROM department_tasks').all() as any[];
    const stats = calculateTaskStats(taskRows);
    const now = new Date().toISOString();
    const reviewId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO weekly_reviews (
        id, department_id, week_ending, tasks_assigned, tasks_approved,
        tasks_pending, tasks_overdue, tasks_revision, challenges_summary,
        sunday_focus, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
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
      req.user!.id,
      now
    );

    writeAuditLog(req.user!.id, 'WEEKLY_REVIEW_RECORDED', 'weekly_review', reviewId, `Recorded weekly review for week ending ${weekEnding}.`);
    return res.status(201).json({ success: true, id: reviewId });
  });

  // Schedule Meeting (HOD or SUPER_ADMIN)
  app.post('/api/meetings', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const { title, meetingDate, meetingTime, venue, agenda } = req.body || {};
    if (!title || !meetingDate || !meetingTime || !venue) {
      return res.status(400).json({ error: 'Title, date, time, and venue are required.' });
    }
    const { dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    const meetingId = crypto.randomUUID();

    db.prepare(`
      INSERT INTO meetings (
        id, department_id, title, meeting_date, meeting_time, venue,
        agenda, notes, decisions, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '', '', 'Scheduled', ?, ?, ?)
    `).run(meetingId, dept.id, title.trim(), meetingDate, meetingTime, venue.trim(), String(agenda || '').trim(), req.user!.id, now, now);

    const members = db.prepare('SELECT id FROM profiles WHERE is_active = 1').all() as any[];
    for (const m of members) {
      db.prepare('INSERT INTO meeting_attendees (id, meeting_id, member_id, attended) VALUES (?, ?, ?, 0)').run(
        crypto.randomUUID(),
        meetingId,
        m.id
      );
      if (m.id !== req.user!.id) {
        createNotification(
          m.id,
          'Media Team Meeting Scheduled',
          `${title.trim()} on ${meetingDate} at ${meetingTime} (${venue.trim()}).`,
          'meeting',
          'meetings',
          meetingId
        );
      }
    }

    writeAuditLog(req.user!.id, 'MEETING_SCHEDULED', 'meeting', meetingId, `Scheduled "${title.trim()}" on ${meetingDate}.`);
    return res.status(201).json({ success: true, id: meetingId });
  });

  // Update Meeting Notes, Decisions & Attendance
  app.patch('/api/meetings/:id', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const meetingId = req.params.id;
    const meeting = db.prepare('SELECT * FROM meetings WHERE id = ?').get(meetingId) as any;
    if (!meeting) return res.status(404).json({ error: 'Meeting not found.' });

    const { notes, decisions, status, attendedMemberIds } = req.body || {};
    const now = new Date().toISOString();
    const nextStatus = ['Scheduled', 'Completed', 'Cancelled'].includes(status) ? status : meeting.status;

    db.prepare(`
      UPDATE meetings SET notes = ?, decisions = ?, status = ?, updated_at = ? WHERE id = ?
    `).run(
      typeof notes === 'string' ? notes : meeting.notes,
      typeof decisions === 'string' ? decisions : meeting.decisions,
      nextStatus,
      now,
      meetingId
    );

    if (Array.isArray(attendedMemberIds)) {
      const attendedSet = new Set(attendedMemberIds);
      const rows = db.prepare('SELECT id, member_id FROM meeting_attendees WHERE meeting_id = ?').all(meetingId) as any[];
      for (const r of rows) {
        db.prepare('UPDATE meeting_attendees SET attended = ? WHERE id = ?').run(attendedSet.has(r.member_id) ? 1 : 0, r.id);
      }
    }

    return res.json({ success: true });
  });

  // Add Action Point to Meeting
  app.post('/api/meetings/:id/action-points', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const meetingId = req.params.id;
    const meeting = db.prepare('SELECT id FROM meetings WHERE id = ?').get(meetingId);
    if (!meeting) return res.status(404).json({ error: 'Meeting not found.' });

    const { description, assignedTo, dueDate } = req.body || {};
    if (!description || typeof description !== 'string' || description.trim().length < 3) {
      return res.status(400).json({ error: 'Action point description is required.' });
    }

    const apId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO meeting_action_points (id, meeting_id, description, assigned_to, due_date, is_completed, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(apId, meetingId, description.trim(), assignedTo || null, dueDate || null, new Date().toISOString());

    return res.status(201).json({ success: true, id: apId });
  });

  // Convert Meeting Action Point into Trackable Task
  app.post('/api/action-points/:id/convert-to-task', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const ap = db.prepare('SELECT * FROM meeting_action_points WHERE id = ?').get(req.params.id) as any;
    if (!ap) return res.status(404).json({ error: 'Action point not found.' });
    if (ap.converted_task_id) {
      return res.status(400).json({ error: 'This action point has already been converted into a task.' });
    }

    const assigneeId = req.body?.assignedTo || ap.assigned_to;
    if (!assigneeId) {
      return res.status(400).json({ error: 'Please assign a Media Team member before converting to a task.' });
    }

    const { org, dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    const taskId = crypto.randomUUID();
    const deadlineIso = ap.due_date
      ? new Date(ap.due_date).toISOString()
      : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO department_tasks (
        id, organization_id, department_id, title, description, instructions,
        priority, status, start_date, deadline, created_by, is_recurring, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'Converted from Media Team meeting action point.', 'Normal', 'Pending', ?, ?, ?, 0, ?, ?)
    `).run(taskId, org.id, dept.id, ap.description, 'Action point generated during Media Team review meeting.', now, deadlineIso, req.user!.id, now, now);

    db.prepare('INSERT INTO task_assignments (id, task_id, member_id, assigned_by, assigned_at) VALUES (?, ?, ?, ?, ?)').run(
      crypto.randomUUID(),
      taskId,
      assigneeId,
      req.user!.id,
      now
    );

    db.prepare('UPDATE meeting_action_points SET converted_task_id = ?, assigned_to = ? WHERE id = ?').run(taskId, assigneeId, ap.id);

    db.prepare(`
      INSERT INTO task_activity_logs (id, task_id, actor_id, action, previous_status, new_status, details, created_at)
      VALUES (?, ?, ?, 'CONVERTED_FROM_MEETING', NULL, 'Pending', 'Created from meeting action point.', ?)
    `).run(crypto.randomUUID(), taskId, req.user!.id, now);

    createNotification(
      assigneeId,
      'Action Point Converted to Task',
      `A meeting action point "${ap.description}" was assigned to you as a task.`,
      'task',
      'my-tasks',
      taskId
    );

    return res.status(201).json({ success: true, taskId });
  });

  // Sunday Service Programme CRUD
  app.post('/api/sunday-programmes', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const { serviceDate, serviceTitle, notes } = req.body || {};
    if (!serviceDate || !serviceTitle) {
      return res.status(400).json({ error: 'Service date and title are required.' });
    }
    const { dept } = getBaseOrgAndDept();
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    db.prepare(`
      INSERT INTO sunday_programmes (id, department_id, service_date, service_title, notes, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, dept.id, serviceDate, serviceTitle.trim(), String(notes || '').trim(), req.user!.id, now, now);

    return res.status(201).json({ success: true, id });
  });

  app.post('/api/sunday-programmes/:id/responsibilities', requireAuth, requireRole(['SUPER_ADMIN', 'HOD']), (req: AuthenticatedRequest, res) => {
    const prog = db.prepare('SELECT * FROM sunday_programmes WHERE id = ?').get(req.params.id) as any;
    if (!prog) return res.status(404).json({ error: 'Sunday programme not found.' });

    const { title, category, assignedMemberId, deadline } = req.body || {};
    if (!title || typeof title !== 'string' || title.trim().length < 2) {
      return res.status(400).json({ error: 'Responsibility title is required.' });
    }

    const now = new Date().toISOString();
    const respId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO sunday_responsibilities (id, programme_id, title, category, assigned_member_id, status, deadline, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'Pending', ?, ?, ?)
    `).run(
      respId,
      prog.id,
      title.trim(),
      String(category || 'General Media').trim(),
      assignedMemberId || null,
      deadline || prog.service_date,
      now,
      now
    );

    if (assignedMemberId) {
      createNotification(
        assignedMemberId,
        'Sunday Service Responsibility Assigned',
        `You are assigned "${title.trim()}" for ${prog.service_title} (${prog.service_date}).`,
        'sunday',
        'sunday-preparation',
        prog.id
      );
    }

    return res.status(201).json({ success: true, id: respId });
  });

  app.patch('/api/sunday-responsibilities/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const resp = db.prepare('SELECT * FROM sunday_responsibilities WHERE id = ?').get(req.params.id) as any;
    if (!resp) return res.status(404).json({ error: 'Responsibility not found.' });

    if (req.user!.role === 'MEMBER' && resp.assigned_member_id !== req.user!.id) {
      return res.status(403).json({ error: 'You can only update Sunday responsibilities assigned to you.' });
    }

    const { status } = req.body || {};
    if (!['Pending', 'In Progress', 'Completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    db.prepare('UPDATE sunday_responsibilities SET status = ?, updated_at = ? WHERE id = ?').run(
      status,
      new Date().toISOString(),
      resp.id
    );

    return res.json({ success: true });
  });

  // Notifications mark read
  app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user!.id);
    res.json({ success: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
    db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
    res.json({ success: true });
  });

  // Super Admin Settings Update
  app.patch('/api/settings', requireAuth, requireRole(['SUPER_ADMIN']), (req: AuthenticatedRequest, res) => {
    const {
      organizationName,
      address,
      contactEmail,
      contactPhone,
      allowMemberFileUploads,
      requireHodApproval,
      fridayReviewDay,
      defaultSundayServiceTime,
    } = req.body || {};

    const now = new Date().toISOString();
    const { org } = getBaseOrgAndDept();

    if (organizationName) {
      db.prepare('UPDATE organizations SET name = ?, address = ?, contact_email = ?, contact_phone = ? WHERE id = ?').run(
        String(organizationName).trim(),
        String(address || '').trim(),
        String(contactEmail || '').trim(),
        String(contactPhone || '').trim(),
        org.id
      );
    }

    db.prepare(`
      UPDATE app_settings
      SET organization_name = ?, allow_member_file_uploads = ?, require_hod_approval = ?,
          friday_review_day = ?, default_sunday_service_time = ?, updated_at = ?
      WHERE id = 'default'
    `).run(
      String(organizationName || org.name).trim(),
      allowMemberFileUploads ? 1 : 0,
      requireHodApproval ? 1 : 0,
      String(fridayReviewDay || 'Friday'),
      String(defaultSundayServiceTime || '08:00'),
      now
    );

    writeAuditLog(req.user!.id, 'SETTINGS_UPDATED', 'app_settings', 'default', `${req.user!.fullName} updated ServeFlow workspace settings.`);
    res.json({ success: true });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });
}
