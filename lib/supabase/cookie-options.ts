import type { CookieOptionsWithName } from '@supabase/ssr'

// The v0 preview renders the app inside a cross-site iframe, where browsers drop SameSite=Lax
// cookies. Outside production the session cookie must be SameSite=None; Secure or login loops.
export const supabaseCookieOptions: CookieOptionsWithName =
  process.env.NODE_ENV === 'production'
    ? { secure: true, sameSite: 'lax' }
    : { secure: true, sameSite: 'none' }
