'use server'

import { redirect } from 'next/navigation'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  EMAIL_RE,
  USERNAME_HINT,
  USERNAME_RE,
  normalizeEmail,
  normalizeUsername,
  placeholderEmail,
} from '@/lib/username'

export type SetupState = { error?: string; username?: string; email?: string; displayName?: string }

export async function bootstrapAdmin(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const username = normalizeUsername(formData.get('username'))
  const email = normalizeEmail(formData.get('email'))
  const displayName = String(formData.get('display_name') ?? '').trim()
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  const keep = { username, email, displayName }

  if (!displayName) return { ...keep, error: '請輸入顯示名稱。' }
  if (!USERNAME_RE.test(username)) return { ...keep, error: USERNAME_HINT }
  if (email && !EMAIL_RE.test(email)) return { ...keep, error: '請輸入有效電郵，或者留空。' }
  if (password.length < 8) return { ...keep, error: '密碼最少 8 個字元。' }
  if (password !== confirm) return { ...keep, error: '兩次輸入嘅密碼唔一樣。' }

  const admin = createAdminClient()
  const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true })
  if ((count ?? 0) > 0) redirect('/login')

  const { data: yards } = await admin.from('yards').select('code').order('sort_order')
  const yardCodes = (yards ?? []).map((y) => y.code as string)

  const { error } = await admin.auth.admin.createUser({
    email: email || placeholderEmail(username),
    password,
    email_confirm: true,
    app_metadata: { role: 'admin' },
    user_metadata: {
      username,
      display_name: displayName,
      yard_codes: yardCodes,
      default_yard: yardCodes[0] ?? null,
    },
  })

  if (error) {
    console.error('[setup] create admin failed', error.code, error.status)
    if (error.code === 'weak_password') return { ...keep, error: '密碼強度不足，請用更長或者更複雜嘅密碼。' }
    return { ...keep, error: '建立帳號失敗，請再試。' }
  }

  redirect('/login?setup=done')
}
