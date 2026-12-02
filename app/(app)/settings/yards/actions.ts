'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import type { YardModule } from '@/lib/yard-modules'

export type YardSettingsState = { error?: string; ok?: string; savedAt?: number }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CODE_RE = /^[A-Z]{1,3}$/
const MODULES: YardModule[] = ['fridge', 'transfer', 'fuel', 'route_map']

function text(formData: FormData, key: string, max = 200) {
  const v = String(formData.get(key) ?? '').trim()
  return v ? v.slice(0, max) : null
}

export async function saveYard(_prev: YardSettingsState, formData: FormData): Promise<YardSettingsState> {
  await requireRole('admin')

  const code = (text(formData, 'code', 3) ?? '').toUpperCase()
  const name = text(formData, 'name', 60)
  const address = text(formData, 'address', 200)
  const email = (text(formData, 'email', 120) ?? '').toLowerCase()
  const tel = text(formData, 'tel', 80)
  const fax = text(formData, 'fax', 80)

  if (!CODE_RE.test(code)) return { error: '場地代碼唔啱。' }
  if (!name) return { error: '請輸入場地名稱。' }
  if (!address) return { error: '請輸入地址。' }
  if (!EMAIL_RE.test(email)) return { error: '內部寄件電郵格式唔啱。' }

  const modules = MODULES.filter((m) => formData.get(`module_${m}`) === 'on')
  if (modules.length === 0) return { error: '至少要開一個模組。' }

  const supabase = await createClient()
  const { error } = await supabase
    .from('yards')
    .update({
      name,
      address,
      email,
      tel,
      fax,
      modules,
    })
    .eq('code', code)

  if (error) {
    console.error('[yards] save failed', code, error.message)
    return { error: '儲存失敗，請再試。' }
  }

  revalidatePath('/settings/yards')
  revalidatePath('/', 'layout')
  return { ok: `已儲存 ${name}`, savedAt: Date.now() }
}
