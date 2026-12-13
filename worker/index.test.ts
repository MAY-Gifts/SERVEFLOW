import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from './index';
import type { Env } from './env';

function createMockD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  const makeStmt = (sql: string, bound: unknown[] = []) => {
    const stmtObj: any = {
      bind(...params: unknown[]) {
        return makeStmt(sql, params);
      },
      async first<T = Record<string, unknown>>(col?: string): Promise<T | null> {
        const row = sqlite.prepare(sql).get(...(bound as any[])) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (col) return (row[col] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const results = sqlite.prepare(sql).all(...(bound as any[])) as T[];
        return { results, success: true, meta: {} as any };
      },
      async run(): Promise<D1Result> {
        sqlite.prepare(sql).run(...(bound as any[]));
        return { results: [], success: true, meta: {} as any };
      },
      async raw(): Promise<any[]> {
        return [];
      },
      _exec() {
        const trimmed = sql.trim();
        if (bound.length === 0 && /^CREATE\s/i.test(trimmed)) {
          sqlite.exec(trimmed);
        } else {
          sqlite.prepare(sql).run(...(bound as any[]));
        }
      },
    };
    return stmtObj;
  };

  return {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(stmts: any[]) {
      const results: D1Result[] = [];
      for (const s of stmts) {
        s._exec();
        results.push({ results: [], success: true, meta: {} as any });
      }
      return results;
    },
    async exec(sql: string) {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  } as unknown as D1Database;
}

function createTestEnv(): Env {
  return {
    DB: createMockD1(),
    APP_ENV: 'test',
    APP_URL: 'https://serveflow.workers.dev',
    ASSETS: {
      async fetch(input: RequestInfo | URL) {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
        if (url.pathname.startsWith('/assets/')) {
          return new Response('/* css */', { status: 200, headers: { 'Content-Type': 'text/css' } });
        }
        return new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    } as unknown as Fetcher,
  };
}

test('Worker serves health check, SPA routes, and JSON 404 for unknown API paths with security headers', async () => {
  const env = createTestEnv();

  const healthRes = await worker.fetch(new Request('https://serveflow.workers.dev/api/health'), env);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(healthRes.headers.get('Cache-Control'), 'no-store');
  const healthJson = (await healthRes.json()) as any;
  assert.equal(healthJson.runtime, 'cloudflare-workers');

  const unauthWorkspace = await worker.fetch(new Request('https://serveflow.workers.dev/api/workspace'), env);
  assert.equal(unauthWorkspace.status, 401);

  const spaRes = await worker.fetch(new Request('https://serveflow.workers.dev/dashboard/reports'), env);
  assert.equal(spaRes.status, 200);
  assert.equal(spaRes.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(await spaRes.text(), /SPA/);
});

test('Worker end-to-end bootstrap, login, workspace fetch, unknown API 404, and CSRF rejection flow', async () => {
  const env = createTestEnv();

  // Initial status shows setup needed
  const status1 = await worker.fetch(new Request('https://serveflow.workers.dev/api/auth/status'), env);
  assert.equal(((await status1.json()) as any).needsSetup, true);

  // Cross-origin POST rejected with 403
  const evilPost = await worker.fetch(
    new Request('https://serveflow.workers.dev/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'X-Requested-With': 'serveflow-spa',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }),
    env
  );
  assert.equal(evilPost.status, 403);

  // Valid bootstrap creates Super Admin
  const bootRes = await worker.fetch(
    new Request('https://serveflow.workers.dev/api/auth/bootstrap', {
      method: 'POST',
      headers: {
        Origin: 'https://serveflow.workers.dev',
        'X-Requested-With': 'serveflow-spa',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fullName: 'Pastor Tunde Adeyemi',
        email: 'admin@truevine.org',
        password: 'MediaPassword123',
      }),
    }),
    env
  );
  assert.equal(bootRes.status, 201);
  const bootJson = (await bootRes.json()) as any;
  assert.equal(bootJson.user.role, 'SUPER_ADMIN');
  assert.ok(bootJson.token);

  // Authenticated workspace fetch succeeds with real seeded Media Team and empty tasks
  const wsRes = await worker.fetch(
    new Request('https://serveflow.workers.dev/api/workspace', {
      headers: { Authorization: `Bearer ${bootJson.token}` },
    }),
    env
  );
  assert.equal(wsRes.status, 200);
  const wsJson = (await wsRes.json()) as any;
  assert.equal(wsJson.organization.name, 'RCCG True Vine Assembly');
  assert.equal(wsJson.department.name, 'Media Team');
  assert.equal(wsJson.tasks.length, 0);

  // Authenticated unknown API route returns JSON 404
  const notFoundRes = await worker.fetch(
    new Request('https://serveflow.workers.dev/api/does-not-exist', {
      headers: { Authorization: `Bearer ${bootJson.token}` },
    }),
    env
  );
  assert.equal(notFoundRes.status, 404);
  assert.equal(((await notFoundRes.json()) as any).error, 'API endpoint not found.');
});

test('public/_headers uses valid Cloudflare Workers Static Assets syntax without block comments', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const raw = readFileSync(resolve(process.cwd(), 'public/_headers'), 'utf8');
  const lines = raw.split(/\r?\n/);

  let inRule = false;
  let ruleCount = 0;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed.startsWith('/')) {
      inRule = true;
      ruleCount++;
      continue;
    }
    assert.ok(inRule, `Header line appeared before path rule: ${rawLine}`);
    assert.ok(trimmed.includes(':'), `Expected colon-separated header pair: ${rawLine}`);
    const colonIdx = trimmed.indexOf(':');
    const name = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    assert.ok(name && !name.includes(' '), `Invalid header name: ${name}`);
    assert.ok(val.length > 0, `Empty header value for ${name}`);
  }

  assert.equal(ruleCount, 3);
  assert.match(raw, /X-Content-Type-Options:\s*nosniff/);
  assert.match(raw, /X-Frame-Options:\s*DENY/);
  assert.match(raw, /Referrer-Policy:\s*strict-origin-when-cross-origin/);
  assert.match(raw, /Permissions-Policy:\s*camera=\(\), microphone=\(\), geolocation=\(\)/);
  assert.match(raw, /Cache-Control:\s*no-cache/);
  assert.match(raw, /Cache-Control:\s*public, max-age=31536000, immutable/);
});
