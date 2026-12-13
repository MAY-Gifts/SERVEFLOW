import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db';
import { getSupabaseAdmin, getSupabaseConfig } from './supabaseAdmin';
import type { RoleCode, UserProfile } from '../src/types';

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  sessionToken?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function mapProfileRow(row: any): UserProfile {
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

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      result[k] = v;
    }
  }
  return result;
}

export function setSessionCookie(req: Request, res: Response, token: string, rememberMe: boolean) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = rememberMe ? 7 * 24 * 60 * 60 : 12 * 60 * 60; // seconds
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
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = ['sf_session=', 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createSession(userId: string, rememberMe: boolean): string {
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const ttlMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 12 * 60 * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(crypto.randomUUID(), userId, tokenHash, rememberMe ? 1 : 0, expiresAt, now.toISOString());

  return rawToken;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies.sf_session || null;

    // 1. Check Supabase JWT if Supabase is configured and Bearer token provided
    const supaCfg = getSupabaseConfig();
    if (supaCfg.configured && bearerToken) {
      const supaAdmin = getSupabaseAdmin();
      if (supaAdmin) {
        const { data: userData, error } = await supaAdmin.auth.getUser(bearerToken);
        if (!error && userData.user) {
          const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ? OR email = ?').get(
            userData.user.id,
            userData.user.email || ''
          ) as any;
          if (profileRow && profileRow.is_active) {
            req.user = mapProfileRow(profileRow);
            req.sessionToken = bearerToken;
            return next();
          }
        }
      }
    }

    // 2. Check signed session token (cookie first, then Bearer)
    const sessionToken = cookieToken || bearerToken;
    if (!sessionToken) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    const tokenHash = hashToken(sessionToken);
    const session = db
      .prepare('SELECT * FROM sessions WHERE token_hash = ?')
      .get(tokenHash) as any;

    if (!session) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    if (new Date(session.expires_at).getTime() < Date.now()) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(session.id);
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }

    const profileRow = db.prepare('SELECT * FROM profiles WHERE id = ?').get(session.user_id) as any;
    if (!profileRow || !profileRow.is_active) {
      return res.status(403).json({ error: 'Your account is deactivated or unavailable.' });
    }

    req.user = mapProfileRow(profileRow);
    req.sessionToken = sessionToken;
    return next();
  } catch (err) {
    console.error('Auth middleware error:', err);
    return res.status(500).json({ error: 'Authentication verification failed.' });
  }
}

export function requireRole(allowedRoles: RoleCode[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to perform this action.' });
    }
    return next();
  };
}

export function verifyCsrfProtection(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const expectedHosts = new Set<string>();
  const forwardedHost = req.headers['x-forwarded-host'];
  const hostHeader = req.headers.host;
  if (typeof forwardedHost === 'string' && forwardedHost) expectedHosts.add(forwardedHost);
  if (typeof hostHeader === 'string' && hostHeader) expectedHosts.add(hostHeader);
  if (process.env.APP_URL) {
    try {
      expectedHosts.add(new URL(process.env.APP_URL).host);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (!expectedHosts.has(originHost)) {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }

  const hasCustomHeader = req.headers['x-requested-with'] === 'serveflow-spa';
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (hasCustomHeader || hasBearer || origin) {
    return next();
  }
  return res.status(403).json({ error: 'Invalid request origin.' });
}
