'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type SignInState = { error?: string; email?: string }

export async function signIn(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const password = String(formData.get('password') ?? '')

  if (!email || !password) return { error: '請輸入電郵同密碼。', email }

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })

  if (error) {
    if (error.status === 429) return { error: '嘗試次數太多，請稍後再試。', email }
    if (error.code === 'user_banned') return { error: '帳號已停用，請聯絡管理員。', email }
    if (error.code === 'invalid_credentials' || error.status === 400) {
      return { error: '電郵或者密碼唔正確。', email }
    }
    console.error('[auth] sign-in failed', error.code, error.status)
    return { error: '登入時發生錯誤，請再試。', email }
  }

  redirect('/')
}
