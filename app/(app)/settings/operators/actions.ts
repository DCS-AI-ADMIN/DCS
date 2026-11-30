'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type OperatorFormState = { error?: string; ok?: string; savedAt?: number }

const UUID_RE = /^[0-9a-f-]{36}$/i

function refresh() {
  revalidatePath('/settings/operators')
  revalidatePath('/', 'layout')
}

export async function addOperator(_prev: OperatorFormState, formData: FormData): Promise<OperatorFormState> {
  await requireRole('admin')
  const name = String(formData.get('name') ?? '').trim()
  if (!name) return { error: '請輸入使用者名稱。' }
  if (name.length > 30) return { error: '名稱最多 30 個字。' }

  const supabase = await createClient()
  const { data: last } = await supabase
    .from('operators')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle()
  const { error } = await supabase.from('operators').insert({ name, sort_order: (last?.sort_order ?? 0) + 1 })
  if (error) {
    if (error.code === '23505') return { error: `「${name}」已經喺名單入面。` }
    console.error('[operators] insert failed', error.code, error.message)
    return { error: '新增失敗，請再試。' }
  }
  refresh()
  return { ok: `已加入 ${name}`, savedAt: Date.now() }
}

export async function removeOperator(id: string): Promise<OperatorFormState> {
  await requireRole('admin')
  if (!UUID_RE.test(id)) return { error: '搵唔到呢個使用者。' }
  const supabase = await createClient()
  const { error } = await supabase.from('operators').delete().eq('id', id)
  if (error) {
    console.error('[operators] delete failed', error.code, error.message)
    return { error: '刪除失敗，請再試。' }
  }
  refresh()
  return { ok: '已刪除' }
}
