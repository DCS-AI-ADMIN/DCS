'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type ScheduleFormState = { error?: string; ok?: string; savedAt?: number }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const STATUSES = ['NORMAL', 'SHORTENED', 'CLOSED'] as const
type Status = (typeof STATUSES)[number]

function field(formData: FormData, key: string) {
  return String(formData.get(key) ?? '').trim()
}

export async function saveScheduleOverride(_prev: ScheduleFormState, formData: FormData): Promise<ScheduleFormState> {
  await requireRole('admin')

  const yard = field(formData, 'yard')
  const start = field(formData, 'start')
  const end = field(formData, 'end') || start
  const status = field(formData, 'status') as Status
  const businessStart = field(formData, 'business_start')
  const businessEnd = field(formData, 'business_end')
  const custom = formData.get('custom') === 'on' && status !== 'CLOSED'
  const note = field(formData, 'note').slice(0, 200)
  const slots = [...new Set(formData.getAll('slot').map((s) => String(s).trim()).filter(Boolean))].sort()

  if (!yard) return { error: '請揀場。' }
  if (!DATE_RE.test(start) || !DATE_RE.test(end)) return { error: '請輸入日期。' }
  if (end < start) return { error: '結束日期唔可以早過開始日期。' }
  if (!STATUSES.includes(status)) return { error: '請揀營業狀態。' }
  if (status === 'SHORTENED') {
    if (!TIME_RE.test(businessStart) || !TIME_RE.test(businessEnd)) return { error: '縮短營業要填開工同收工時間。' }
    if (businessStart >= businessEnd) return { error: '收工時間要遲過開工時間。' }
  }
  if (custom) {
    if (slots.length === 0) return { error: '自訂時段最少要有 1 個量溫時間。' }
    if (slots.length > 12) return { error: '自訂時段最多 12 個。' }
    const bad = slots.find((s) => !TIME_RE.test(s))
    if (bad) return { error: `時間格式唔啱：${bad}` }
    if (status === 'SHORTENED') {
      const outside = slots.filter((s) => s < businessStart || s > businessEnd)
      if (outside.length) return { error: `${outside.join('、')} 唔喺營業時間（${businessStart}–${businessEnd}）之內。` }
    }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_schedule_override', {
    p_yard: yard,
    p_start: start,
    p_end: end,
    p_status: status,
    p_business_start: status === 'SHORTENED' ? businessStart : null,
    p_business_end: status === 'SHORTENED' ? businessEnd : null,
    p_custom: custom,
    p_slots: custom ? slots : [],
    p_note: note,
  })
  if (error) return { error: error.message }

  const result = data as { synced: number; locked: string[] } | null
  revalidatePath('/settings/schedule')
  revalidatePath(`/${yard}/fridge`)

  const locked = result?.locked?.length ? `（${result.locked.join('、')} 已埋數，冇改到雪櫃表）` : ''
  return { ok: `已儲存${locked}`, savedAt: Date.now() }
}

export async function deleteScheduleOverride(yard: string, date: string): Promise<{ error?: string }> {
  await requireRole('admin')
  if (!DATE_RE.test(date)) return { error: '日期唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_schedule_override', { p_yard: yard, p_date: date })
  if (error) return { error: error.message }
  revalidatePath('/settings/schedule')
  revalidatePath(`/${yard}/fridge`)
  return {}
}

export async function savePlannedHolidays(_prev: ScheduleFormState, formData: FormData): Promise<ScheduleFormState> {
  await requireRole('admin')
  const yards = [...new Set(formData.getAll('yard').map((v) => String(v).trim()).filter(Boolean))]
  const dates = [...new Set(formData.getAll('date').map((v) => String(v).trim()).filter(Boolean))].sort()
  if (yards.length === 0) return { error: '請揀場。' }
  if (dates.length === 0) return { error: '請輸入日子。' }
  if (dates.some((d) => !DATE_RE.test(d))) return { error: '日期格式唔啱。' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('save_planned_holidays', { p_yards: yards, p_dates: dates })
  if (error) return { error: error.message }

  const result = data as { saved: number; locked: string[]; blocked: string[] } | null
  revalidatePath('/settings/schedule')
  for (const yard of yards) {
    revalidatePath(`/${yard}/fridge`)
    revalidatePath(`/${yard}/readings`)
  }

  const locked = result?.locked?.length ? `（${result.locked.join('、')} 已埋數，開日時會跟假期）` : ''
  if (result?.blocked?.length) {
    return { error: `已儲存，但未能即時改時段：${result.blocked.join('；')}${locked}`, savedAt: Date.now() }
  }
  return { ok: `已設為假期時段${locked}`, savedAt: Date.now() }
}

export async function deletePlannedHoliday(yard: string, date: string): Promise<{ error?: string }> {
  await requireRole('admin')
  if (!yard) return { error: '請揀場。' }
  if (!DATE_RE.test(date)) return { error: '日期唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_planned_holiday', { p_yard: yard, p_date: date })
  if (error) return { error: error.message }
  revalidatePath('/settings/schedule')
  revalidatePath(`/${yard}/fridge`)
  revalidatePath(`/${yard}/readings`)
  return {}
}
