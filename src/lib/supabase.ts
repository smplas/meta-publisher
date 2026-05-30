import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Server-only admin client (bypasses RLS via service-role key). Use this
// inside route handlers and server components — never ship the service
// role key to the browser.
let _admin: SupabaseClient | null = null

export function createAdminClient(): SupabaseClient {
  if (_admin) return _admin
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    throw new Error(
      'Supabase not configured: set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY',
    )
  }
  _admin = createClient(url, key, { auth: { persistSession: false } })
  return _admin
}
