'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type FuelSettingsState = { error?: string; ok?: string; savedAt?: number }

const UUID_RE = /^[0-9a-f-]{36}$/i
const KINDS = new Set(['supplier', 'equipment_company', 'equipment'])

function text(formData: FormData, key: string, max = 80) {
  const v = String(formData.get(key) ?? '').trim()
  return v ? v.slice(0, max) : null
}

function refresh() {
  revalidatePath('/settings/fuel')
  revalidatePath('/', 'layout')
}

export async function saveFuelParty(_prev: FuelSettingsState, formData: FormData): Promise<FuelSettingsState> {
  await requireRole('admin')

  const id = text(formData, 'id', 64)
  const kind = text(formData, 'kind', 32)
  const name = text(formData, 'name', 60)
  const isDefault = formData.get('is_default') === 'on'
  const isActive = id ? formData.get('is_active') === 'on' : true

  if (!kind || !KINDS.has(kind)) return { error: '請選擇類型。' }
  if (!name) return { error: '請輸入名稱。' }
  if (id && !UUID_RE.test(id)) return { error: '搵唔到呢個主檔。' }

  const supabase = await createClient()

  if (isDefault) {
    const { error: clearError } = await supabase
      .from('fuel_parties')
      .update({ is_default: false })
      .eq('kind', kind)
      .eq('is_default', true)
    if (clearError) {
      console.error('[fuel-parties] clear default failed', clearError.message)
      return { error: '儲存失敗，請再試。' }
    }
  }

  const row = {
    kind,
    name,
    is_default: isDefault,
    is_active: isActive,
  }

  const { error } = id
    ? await supabase.from('fuel_parties').update(row).eq('id', id)
    : await supabase.from('fuel_parties').insert(row)

  if (error) {
    console.error('[fuel-parties] save failed', error.code, error.message)
    if (error.code === '23505') return { error: '呢個名稱已經存在。' }
    return { error: '儲存失敗，請再試。' }
  }

  refresh()
  return { ok: id ? '已儲存' : `已新增 ${name}`, savedAt: Date.now() }
}

export async function deleteFuelParty(id: string): Promise<FuelSettingsState> {
  await requireRole('admin')
  if (!UUID_RE.test(id)) return { error: '搵唔到呢個主檔。' }

  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('fuel_parties')
    .select('id, name')
    .eq('id', id)
    .maybeSingle<{ id: string; name: string }>()
  if (findError) {
    console.error('[fuel-parties] lookup failed', findError.message)
    return { error: '刪除失敗，請再試。' }
  }
  if (!data) return { error: '搵唔到呢個主檔。' }

  const { error } = await supabase.from('fuel_parties').delete().eq('id', id)
  if (error) {
    console.error('[fuel-parties] delete failed', error.code, error.message)
    return { error: '刪除失敗，請再試。' }
  }

  refresh()
  return { ok: `已刪除 ${data.name}`, savedAt: Date.now() }
}

export async function saveVarianceTargets(
  _prev: FuelSettingsState,
  formData: FormData,
): Promise<FuelSettingsState> {
  await requireRole('admin')
  const supabase = await createClient()

  const { data: yards } = await supabase
    .from('yards')
    .select('code')
    .eq('is_active', true)
    .returns<{ code: string }[]>()

  for (const yard of yards ?? []) {
    const raw = String(formData.get(`variance_${yard.code}`) ?? '').trim()
    if (!raw) continue
    const value = Number(raw)
    if (!Number.isFinite(value)) return { error: `${yard.code} 場順差目標要係數字。` }

    const { data: existing } = await supabase
      .from('config_entries')
      .select('id')
      .eq('scope', 'venue')
      .eq('scope_ref', yard.code)
      .eq('key', 'fuel.variance_target')
      .maybeSingle<{ id: string }>()

    const { error } = existing
      ? await supabase.from('config_entries').update({ value }).eq('id', existing.id)
      : await supabase.from('config_entries').insert({
          scope: 'venue',
          scope_ref: yard.code,
          key: 'fuel.variance_target',
          value,
        })

    if (error) {
      console.error('[fuel] variance save failed', yard.code, error.message)
      return { error: '儲存順差目標失敗，請再試。' }
    }
  }

  refresh()
  return { ok: '已儲存順差目標', savedAt: Date.now() }
}
