import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { encryptSecret } from '@/lib/crypto/secret'

/** Normalize Gmail App Password (spaces optional). */
export function normalizeSmtpAppPassword(raw: string) {
  return raw.replace(/\s+/g, '').trim()
}

export async function upsertUserMailSmtp(
  admin: SupabaseClient,
  userId: string,
  appPassword: string,
  updatedBy: string | null,
) {
  const pass = normalizeSmtpAppPassword(appPassword)
  if (!pass) throw new Error('寄件 App Password 唔可以留空')
  if (pass.length < 8) throw new Error('寄件 App Password 太短，請用 Gmail「應用程式密碼」')

  const cipher = encryptSecret(pass)
  const { error } = await admin.from('profile_mail_secrets').upsert(
    {
      user_id: userId,
      smtp_password_cipher: cipher,
      updated_at: new Date().toISOString(),
      updated_by: updatedBy,
    },
    { onConflict: 'user_id' },
  )
  if (error) throw error
}

export async function clearUserMailSmtp(admin: SupabaseClient, userId: string) {
  const { error } = await admin.from('profile_mail_secrets').delete().eq('user_id', userId)
  if (error) throw error
}
