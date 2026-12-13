import type { Env } from './env';
import { handleApiRequest } from './routes';

function withSecurityHeaders(response: Response, isApi: boolean): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isApi) {
    headers.set('Cache-Control', 'no-store');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Handle API requests exclusively in the Worker runtime
    if (url.pathname.startsWith('/api/')) {
      try {
        const apiResponse = await handleApiRequest(request, env);
        return withSecurityHeaders(apiResponse, true);
      } catch (err: any) {
        if (err?.message === 'PAYLOAD_TOO_LARGE') {
          return withSecurityHeaders(
            new Response(JSON.stringify({ error: 'Request payload exceeds the 8MB limit.' }), {
              status: 413,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }),
            true
          );
        }
        console.error('Worker API unhandled error:', err);
        return withSecurityHeaders(
          new Response(JSON.stringify({ error: 'Internal server error.' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          }),
          true
        );
      }
    }

    // Delegate frontend asset & SPA fallback requests to Cloudflare Static Assets
    if (!env.ASSETS) {
      return withSecurityHeaders(
        new Response('Static assets binding is not configured.', { status: 503 }),
        false
      );
    }

    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse, false);
  },
} satisfies ExportedHandler<Env>;
