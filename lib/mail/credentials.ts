import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { decryptSecret } from '@/lib/crypto/secret'
import { isPlaceholderEmail, normalizeEmail } from '@/lib/username'

export type MailSender = {
  user: string
  pass: string
  from: string
  source: 'user' | 'env'
}

function envSender(): MailSender | null {
  const user = process.env.GMAIL_USER?.trim() || ''
  const pass = process.env.GMAIL_APP_PASSWORD?.trim() || ''
  if (!user || !pass) return null
  const from = process.env.MAIL_FROM?.trim() || `DCS <${user}>`
  return { user, pass, from, source: 'env' }
}

/** Load encrypted SMTP App Password for a profile (service role). */
export async function userHasMailSmtp(userId: string) {
  const admin = createAdminClient()
  const { data } = await admin
    .from('profile_mail_secrets')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  return Boolean(data)
}

export async function listUsersWithMailSmtp(userIds: string[]) {
  if (userIds.length === 0) return new Set<string>()
  const admin = createAdminClient()
  const { data } = await admin.from('profile_mail_secrets').select('user_id').in('user_id', userIds)
  return new Set((data ?? []).map((r) => r.user_id as string))
}

/**
 * Prefer the acting user's email + stored App Password;
 * fall back to shared GMAIL_* env (legacy / emergency).
 */
export async function resolveMailSender(userId: string | null | undefined): Promise<MailSender | null> {
  if (userId) {
    const admin = createAdminClient()
    const [{ data: secret }, { data: auth }] = await Promise.all([
      admin
        .from('profile_mail_secrets')
        .select('smtp_password_cipher')
        .eq('user_id', userId)
        .maybeSingle<{ smtp_password_cipher: string }>(),
      admin.auth.admin.getUserById(userId),
    ])

    const emailRaw = auth.user?.email ?? ''
    const email = isPlaceholderEmail(emailRaw) ? '' : normalizeEmail(emailRaw)
    if (secret?.smtp_password_cipher && email) {
      try {
        const pass = decryptSecret(secret.smtp_password_cipher).replace(/\s+/g, '')
        if (pass) {
          const display =
            (auth.user?.user_metadata?.display_name as string | undefined)?.trim() || 'DCS'
          return {
            user: email,
            pass,
            from: `${display} <${email}>`,
            source: 'user',
          }
        }
      } catch (err) {
        console.error('[mail.credentials] decrypt failed', userId, err)
      }
    }
  }

  return envSender()
}

export function isEnvMailConfigured() {
  return Boolean(envSender())
}
