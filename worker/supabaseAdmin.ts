import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Env } from './env';

export function getSupabaseConfig(env: Env) {
  const url = env.SUPABASE_URL || '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = env.SUPABASE_ANON_KEY || '';
  return {
    url,
    serviceKey,
    anonKey,
    configured: Boolean(url && serviceKey && url.startsWith('http')),
  };
}

export function getSupabaseAdmin(env: Env): SupabaseClient | null {
  const cfg = getSupabaseConfig(env);
  if (!cfg.configured) return null;
  return createClient(cfg.url, cfg.serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
