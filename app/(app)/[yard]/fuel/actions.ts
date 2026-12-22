'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import type { FuelEntryType } from '@/lib/fuel-types'

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f-]{36}$/i

function dbError(error: { code?: string; message: string }): ActionResult {
  console.error('[fuel] failed', error.code, error.message)
  if (error.code === 'P0001' || error.code === '42501') return { error: error.message }
  if (error.code === '23505') return { error: '順序號衝突，請再試。' }
  if (error.code === '23503') return { error: '呢日未開日，請先喺雪櫃表開日。' }
  return { error: '操作失敗，請再試。' }
}

function refresh(yard: string) {
  revalidatePath(`/${yard}/fuel`)
}

export async function ensureFuelBalance(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('ensure_fuel_balance', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  const { error: syncError } = await supabase.rpc('sync_auto_fuel_variance', {
    p_yard: yard,
    p_date: date,
  })
  if (syncError) return dbError(syncError)
  refresh(yard)
  return { ok: '已準備油缸結餘' }
}

export async function addFuelLog(input: {
  yard: string
  date: string
  entryType: FuelEntryType
  amount: number | null
  companyName: string
  equipmentLabel: string | null
  hourMeter: number | null
  eventTime: string | null
  vehiclePlate: string | null
  supplierName: string | null
  equipmentCompany: string | null
  note: string | null
  varianceTarget: number | null
  refillTarget: string | null
  affectsTank: boolean | null
}): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(input.date)) return { error: '日期格式唔啱。' }
  if (!['refill', 'consumption'].includes(input.entryType)) {
    return { error: '只可以新增用油或入油。' }
  }
  if (input.eventTime && !TIME_RE.test(input.eventTime)) return { error: '時間格式唔啱。' }
  if (input.entryType === 'refill' && !input.refillTarget?.trim()) {
    return { error: '請選擇入油設備。' }
  }

  const supabase = await createClient()
  const { error } = await supabase.rpc('add_fuel_log', {
    p_yard: input.yard,
    p_date: input.date,
    p_entry_type: input.entryType,
    p_amount: input.amount,
    p_company_name: input.companyName,
    p_equipment_label: input.equipmentLabel,
    p_hour_meter: input.hourMeter,
    p_event_time: input.eventTime,
    p_supplier_name: input.supplierName,
    p_equipment_company: input.equipmentCompany,
    p_note: input.note,
    p_meter_delta: null,
    p_tank_delta: null,
    p_variance_target: input.varianceTarget,
    p_vehicle_plate: input.vehiclePlate,
    p_refill_target: input.entryType === 'refill' ? input.refillTarget : null,
    p_affects_tank: input.entryType === 'refill' ? input.affectsTank : true,
  })
  if (error) return dbError(error)
  refresh(input.yard)
  return { ok: '已加入油表' }
}

export async function updateFuelLog(input: {
  yard: string
  fuelLogId: string
  amount: number | null
  companyName: string
  equipmentLabel: string | null
  hourMeter: number | null
  eventTime: string | null
  vehiclePlate: string | null
  supplierName: string | null
  equipmentCompany: string | null
  note: string | null
  refillTarget: string | null
  affectsTank: boolean | null
}): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(input.fuelLogId)) return { error: '紀錄無效。' }
  if (input.eventTime && !TIME_RE.test(input.eventTime)) return { error: '時間格式唔啱。' }
  if (!input.companyName.trim()) return { error: '請填公司。' }
  if (input.amount == null || input.amount <= 0) return { error: '數量要大於 0。' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('update_fuel_log', {
    p_fuel_log_id: input.fuelLogId,
    p_amount: input.amount,
    p_company_name: input.companyName,
    p_equipment_label: input.equipmentLabel,
    p_hour_meter: input.hourMeter,
    p_event_time: input.eventTime,
    p_vehicle_plate: input.vehiclePlate,
    p_supplier_name: input.supplierName,
    p_equipment_company: input.equipmentCompany,
    p_note: input.note,
    p_refill_target: input.refillTarget,
    p_affects_tank: input.affectsTank,
  })
  if (error) return dbError(error)
  refresh(input.yard)
  return { ok: '已修改油表' }
}

export async function deleteFuelLog(yard: string, fuelLogId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(fuelLogId)) return { error: '紀錄無效。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_fuel_log', { p_fuel_log_id: fuelLogId })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已刪除' }
}
