import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { encryptSecret } from '@/lib/crypto/secret'
import { createAdminClient } from '@/lib/supabase/admin'
import { EMAIL_RE, normalizeEmail } from '@/lib/username'

/** Normalize Gmail App Password (spaces optional). */
export function normalizeSmtpAppPassword(raw: string) {
  return String(raw ?? '').replace(/\s+/g, '').trim()
}

/** Gmail App Passwords are 16 letters/digits (often shown as xxxx xxxx xxxx xxxx). */
export function assertSmtpAppPassword(raw: string) {
  const pass = normalizeSmtpAppPassword(raw)
  if (!pass) throw new Error('寄件 App Password 唔可以留空')
  if (!/^[a-zA-Z0-9]{16}$/.test(pass)) {
    throw new Error(
      '請貼上完整 16 位 Gmail「應用程式密碼」（可連空格，例如 abcd efgh ijkl mnop）。唔好填登入密碼。',
    )
  }
  return pass
}

export function assertSmtpEmail(raw: string) {
  const email = normalizeEmail(raw)
  if (!email || !EMAIL_RE.test(email)) {
    throw new Error('寄件電郵格式唔啱。請用產生 App Password 嗰個 Google／Gmail 電郵。')
  }
  return email
}

export async function upsertUserMailSmtp(
  admin: SupabaseClient,
  userId: string,
  input: { smtpEmail: string; appPassword: string },
  updatedBy: string | null,
) {
  const smtpEmail = assertSmtpEmail(input.smtpEmail)
  const pass = assertSmtpAppPassword(input.appPassword)
  const cipher = encryptSecret(pass)
  const { error } = await admin.from('profile_mail_secrets').upsert(
    {
      user_id: userId,
      smtp_email: smtpEmail,
      smtp_password_cipher: cipher,
      updated_at: new Date().toISOString(),
      updated_by: updatedBy,
    },
    { onConflict: 'user_id' },
  )
  if (error) throw error
}

/** Update only smtp_email when password left blank but email changed. */
export async function updateUserMailSmtpEmail(
  admin: SupabaseClient,
  userId: string,
  smtpEmailRaw: string,
  updatedBy: string | null,
) {
  const smtpEmail = assertSmtpEmail(smtpEmailRaw)
  const { data: existing } = await admin
    .from('profile_mail_secrets')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle()
  if (!existing) {
    throw new Error('未有寄件 App Password；請一併填寫 16 位應用程式密碼。')
  }
  const { error } = await admin
    .from('profile_mail_secrets')
    .update({
      smtp_email: smtpEmail,
      updated_at: new Date().toISOString(),
      updated_by: updatedBy,
    })
    .eq('user_id', userId)
  if (error) throw error
}

export async function clearUserMailSmtp(admin: SupabaseClient, userId: string) {
  const { error } = await admin.from('profile_mail_secrets').delete().eq('user_id', userId)
  if (error) throw error
}

export async function getUserMailSmtpMeta(userIds: string[]) {
  if (userIds.length === 0) return new Map<string, { smtpEmail: string | null }>()
  const admin = createAdminClient()
  const { data } = await admin
    .from('profile_mail_secrets')
    .select('user_id, smtp_email')
    .in('user_id', userIds)
  return new Map(
    (data ?? []).map((r) => [
      r.user_id as string,
      { smtpEmail: (r.smtp_email as string | null) ?? null },
    ]),
  )
}
