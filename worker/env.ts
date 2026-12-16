export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  UPLOADS?: R2Bucket;

  // Non-secret runtime configuration (wrangler.jsonc vars)
  APP_ENV?: string;
  APP_URL?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;

  // Private runtime secrets (Cloudflare Secrets via `wrangler secret put`)
  SUPABASE_SERVICE_ROLE_KEY?: string;
  RESEND_API_KEY?: string;
  SESSION_SECRET?: string;
}
