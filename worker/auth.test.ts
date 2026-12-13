import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  hashPassword,
  hashToken,
  parseCookies,
  verifyCsrfProtection,
  verifyPassword,
} from './auth';
import type { Env } from './env';

const mockEnv = {
  APP_URL: 'https://serveflow.workers.dev',
} as Env;

test('PBKDF2 password hashing and constant-time verification succeed for valid passwords and reject wrong ones', async () => {
  const hash = await hashPassword('TrueVine2026');
  assert.ok(hash.startsWith('pbkdf2_sha256$100000$'));
  assert.equal(await verifyPassword('TrueVine2026', hash), true);
  assert.equal(await verifyPassword('WrongPass2026', hash), false);
  assert.equal(await verifyPassword('TrueVine2026', 'invalid-format'), false);
});

test('hashToken produces deterministic SHA-256 hex digest', async () => {
  const a = await hashToken('sample-token-123');
  const b = await hashToken('sample-token-123');
  const c = await hashToken('sample-token-456');
  assert.equal(a.length, 64);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('verifyCsrfProtection blocks cross-origin mutations even with custom SPA header', () => {
  const evilReq = new Request('https://serveflow.workers.dev/api/tasks', {
    method: 'POST',
    headers: {
      Origin: 'https://attacker.example',
      'X-Requested-With': 'serveflow-spa',
    },
  });
  assert.equal(verifyCsrfProtection(evilReq, mockEnv), false);

  const sameOriginReq = new Request('https://serveflow.workers.dev/api/tasks', {
    method: 'POST',
    headers: {
      Origin: 'https://serveflow.workers.dev',
      'X-Requested-With': 'serveflow-spa',
    },
  });
  assert.equal(verifyCsrfProtection(sameOriginReq, mockEnv), true);

  const safeGet = new Request('https://serveflow.workers.dev/api/health', { method: 'GET' });
  assert.equal(verifyCsrfProtection(safeGet, mockEnv), true);
});

test('cookie builders emit secure attributes for HTTPS and parseCookies decodes values', () => {
  const httpsReq = new Request('https://serveflow.workers.dev/api/auth/login', { method: 'POST' });
  const cookie = buildSessionCookie(httpsReq, 'tok_abc', true);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=None/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Partitioned/);

  const cleared = buildClearSessionCookie(httpsReq);
  assert.match(cleared, /Max-Age=0/);

  const parsed = parseCookies('sf_session=tok_abc%2B123; theme=cream');
  assert.equal(parsed.sf_session, 'tok_abc+123');
  assert.equal(parsed.theme, 'cream');
});
