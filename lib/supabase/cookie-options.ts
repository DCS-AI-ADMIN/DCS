import type { CookieOptionsWithName } from '@supabase/ssr'

// The v0 preview renders the app inside a cross-site iframe. Browsers drop SameSite=Lax cookies
// there, and with third-party cookies blocked they also drop unpartitioned SameSite=None ones,
// so outside production the session cookie is SameSite=None; Secure; Partitioned (CHIPS).
export const supabaseCookieOptions: CookieOptionsWithName =
  process.env.NODE_ENV === 'production'
    ? { secure: true, sameSite: 'lax' }
    : { secure: true, sameSite: 'none', partitioned: true }
