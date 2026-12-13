import type { Env } from './env';
import { getSupabaseAdmin, getSupabaseConfig } from './supabaseAdmin';
import type { RoleCode, UserProfile } from '../src/types';

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations: 100000,
        hash: 'SHA-256',
      },
      key,
      256
    )
  );
  return `pbkdf2_sha256$100000$${toHex(salt)}$${toHex(derived)}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = fromHex(parts[2]);
  const expected = fromHex(parts[3]);
  if (!Number.isFinite(iterations) || iterations <= 0 || salt.length === 0 || expected.length === 0) {
    return false;
  }

  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt,
        iterations,
        hash: 'SHA-256',
      },
      key,
      expected.length * 8
    )
  );
  return constantTimeEqual(derived, expected);
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return toHex(new Uint8Array(digest));
}

export function generateOpaqueToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export function mapProfileRow(row: Record<string, any>): UserProfile {
  return {
    id: row.id,
    organizationId: row.organization_id,
    departmentId: row.department_id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone || '',
    role: row.role as RoleCode,
    teamUnit: row.team_unit || 'General Media',
    isActive: Boolean(row.is_active),
    mustChangePassword: Boolean(row.must_change_password),
    avatarInitials: row.avatar_initials,
    lastLoginAt: row.last_login_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseCookies(cookieHeader: string | null): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const rawVal = part.slice(idx + 1).trim();
      try {
        result[k] = decodeURIComponent(rawVal);
      } catch {
        result[k] = rawVal;
      }
    }
  }
  return result;
}

function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get('x-forwarded-proto');
  if (proto) return proto === 'https';
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return true;
  }
}

export function buildSessionCookie(request: Request, token: string, rememberMe: boolean): string {
  const isHttps = isHttpsRequest(request);
  const maxAge = rememberMe ? 7 * 24 * 60 * 60 : 12 * 60 * 60;
  const parts = [
    `sf_session=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(request: Request): string {
  const isHttps = isHttpsRequest(request);
  const parts = ['sf_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export async function createSession(db: D1Database, userId: string, rememberMe: boolean): Promise<string> {
  const rawToken = generateOpaqueToken();
  const tokenHash = await hashToken(rawToken);
  const now = new Date();
  const ttlMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  await db
    .prepare(
      `INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(crypto.randomUUID(), userId, tokenHash, rememberMe ? 1 : 0, expiresAt, now.toISOString())
    .run();

  return rawToken;
}

export function verifyCsrfProtection(request: Request, env: Env): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
    return true;
  }

  const expectedHosts = new Set<string>();
  try {
    expectedHosts.add(new URL(request.url).host);
  } catch {
    // ignore
  }
  const forwardedHost = request.headers.get('x-forwarded-host');
  if (forwardedHost) expectedHosts.add(forwardedHost);
  const hostHeader = request.headers.get('host');
  if (hostHeader) expectedHosts.add(hostHeader);
  if (env.APP_URL) {
    try {
      expectedHosts.add(new URL(env.APP_URL).host);
    } catch {
      // ignore invalid APP_URL
    }
  }

  // If an Origin header is supplied by the browser, it must strictly match an allowed host.
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (!expectedHosts.has(originHost)) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const hasCustomHeader = request.headers.get('x-requested-with') === 'serveflow-spa';
  const hasBearer = Boolean(request.headers.get('authorization')?.startsWith('Bearer '));
  if (hasCustomHeader || hasBearer) {
    return true;
  }

  if (origin) {
    return true;
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      return expectedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  return false;
}

export async function authenticateRequest(
  request: Request,
  db: D1Database,
  env: Env
): Promise<{ user?: UserProfile; sessionToken?: string; errorStatus?: number; errorMessage?: string }> {
  const authHeader = request.headers.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookies = parseCookies(request.headers.get('cookie'));
  const cookieToken = cookies.sf_session || null;

  // 1. Verify Supabase JWT if Supabase is configured and Bearer token provided
  const supaCfg = getSupabaseConfig(env);
  if (supaCfg.configured && bearerToken) {
    const supaAdmin = getSupabaseAdmin(env);
    if (supaAdmin) {
      const { data: userData, error } = await supaAdmin.auth.getUser(bearerToken);
      if (!error && userData.user) {
        const profileRow = await db
          .prepare('SELECT * FROM profiles WHERE id = ? OR email = ?')
          .bind(userData.user.id, userData.user.email || '')
          .first<Record<string, any>>();
        if (profileRow && profileRow.is_active) {
          return { user: mapProfileRow(profileRow), sessionToken: bearerToken };
        }
      }
    }
  }

  // 2. Verify D1 session token (cookie first, then Bearer)
  const sessionToken = cookieToken || bearerToken;
  if (!sessionToken) {
    return { errorStatus: 401, errorMessage: 'Authentication required. Please sign in.' };
  }

  const tokenHash = await hashToken(sessionToken);
  const session = await db
    .prepare('SELECT * FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .first<Record<string, any>>();

  if (!session) {
    return { errorStatus: 401, errorMessage: 'Session expired or invalid. Please sign in again.' };
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(session.id).run();
    return { errorStatus: 401, errorMessage: 'Your session has expired. Please sign in again.' };
  }

  const profileRow = await db
    .prepare('SELECT * FROM profiles WHERE id = ?')
    .bind(session.user_id)
    .first<Record<string, any>>();

  if (!profileRow || !profileRow.is_active) {
    return { errorStatus: 403, errorMessage: 'Your account is deactivated or unavailable.' };
  }

  return { user: mapProfileRow(profileRow), sessionToken };
}
