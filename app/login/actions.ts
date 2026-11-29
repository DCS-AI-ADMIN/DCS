'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizeUsername } from '@/lib/username'

export type SignInState = { error?: string; username?: string }

const INVALID = '用戶名稱或者密碼唔正確。'

async function resolveEmail(identifier: string) {
  if (identifier.includes('@')) return identifier
  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles')
    .select('user_id')
    .ilike('username', identifier.replace(/[\\%_]/g, '\\$&'))
    .maybeSingle()
  if (!profile) return null
  const { data } = await admin.auth.admin.getUserById(profile.user_id as string)
  return data.user?.email ?? null
}

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const username = normalizeUsername(formData.get('username'))
  const password = String(formData.get('password') ?? '')

  if (!username || !password) return { error: '請輸入用戶名稱同密碼。', username }

  const email = await resolveEmail(username)
  if (!email) return { error: INVALID, username }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    if (error.status === 429) return { error: '嘗試次數太多，請稍後再試。', username }
    if (error.code === 'user_banned') return { error: '帳號已停用，請聯絡管理員。', username }
    if (error.code === 'invalid_credentials' || error.status === 400) return { error: INVALID, username }
    console.error('[auth] sign-in failed', error.code, error.status)
    return { error: '登入時發生錯誤，請再試。', username }
  }

  redirect('/')
}
