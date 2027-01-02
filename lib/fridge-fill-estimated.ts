import 'server-only'
import { slotKey } from '@/lib/dates'
import { estimateFromSetPoint } from '@/lib/fridge-estimate'
import { isReadingRecorded, isSlotMissing, slotCellKind } from '@/lib/fridge-eligibility'
import { isBroken, type FridgeRow, type Reading, type SheetSlot } from '@/lib/fridge-types'
import { createAdminClient } from '@/lib/supabase/admin'

async function loadSheetForFill(yard: string, date: string) {
  const admin = createAdminClient()
  const [{ data: sheet }, { data: slots }, { data: logs }] = await Promise.all([
    admin
      .from('daily_sheets')
      .select('status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<{ status: 'open' | 'closed' }>(),
    admin
      .from('daily_sheet_slots')
      .select('slot_time, label, forced_label, nil_on_transfer')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order')
      .returns<SheetSlot[]>(),
    admin
      .from('internal_fridge_logs')
      .select(
        'id, container_no, customer_id, set_point, entry_date, entry_at, entry_label, exit_date, exit_at, exit_label, freeze_start_label, freeze_stop_at, source, custom_fields',
      )
      .eq('yard_code', yard)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`),
  ])

  if (!sheet) return { sheet: null, slots: [] as SheetSlot[], rows: [] as FridgeRow[] }

  const logList = logs ?? []
  const ids = logList.map((l) => l.id)
  const customers = new Map<
    string,
    { freeze_window_start: string | null; freeze_window_end: string | null; instant_freeze_stop: boolean }
  >()
  if (logList.length) {
    const customerIds = [...new Set(logList.map((l) => l.customer_id).filter(Boolean))]
    if (customerIds.length) {
      const { data: cust } = await admin
        .from('customers')
        .select('id, freeze_window_start, freeze_window_end, instant_freeze_stop')
        .in('id', customerIds)
      for (const c of cust ?? []) customers.set(c.id, c)
    }
  }

  let readings: {
    fridge_log_id: string
    slot_time: string
    value: number | null
    status: Reading['status']
    confirmed_normal: boolean
    is_estimated: boolean
    recorded_at: string | null
  }[] = []
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await admin
      .from('temperature_readings')
      .select('fridge_log_id, slot_time, value, status, confirmed_normal, is_estimated, recorded_at')
      .eq('business_date', date)
      .in('fridge_log_id', ids.slice(i, i + 80))
    if (error) throw error
    readings = readings.concat(data ?? [])
  }

  const readingMap = new Map<string, Record<string, Reading>>()
  for (const r of readings) {
    const m = readingMap.get(r.fridge_log_id) ?? {}
    m[slotKey(r.slot_time)] = {
      value: r.value === null ? null : Number(r.value),
      status: r.status,
      confirmed: r.confirmed_normal,
      isEstimated: Boolean(r.is_estimated),
      recordedAt: r.recorded_at ?? null,
    }
    readingMap.set(r.fridge_log_id, m)
  }

  const rows: FridgeRow[] = logList.map((log) => {
    const win = customers.get(log.customer_id) ?? {
      freeze_window_start: null,
      freeze_window_end: null,
      instant_freeze_stop: false,
    }
    return {
      id: log.id,
      container_no: log.container_no,
      customer_id: log.customer_id,
      customer_name: '',
      set_point: log.set_point === null || log.set_point === undefined ? null : Number(log.set_point),
      entry_date: log.entry_date,
      declared_entry_date: null,
      entry_at: log.entry_at,
      entry_label: log.entry_label,
      exit_date: log.exit_date,
      exit_at: log.exit_at,
      exit_label: log.exit_label,
      freeze_start_label: log.freeze_start_label,
      freeze_stop_at: log.freeze_stop_at,
      source: (log.source as FridgeRow['source']) || 'check_in',
      isNewToday: log.entry_date === date,
      readings: readingMap.get(log.id) ?? {},
      remark: '',
      long_run: false,
      broken: isBroken(log.custom_fields),
      po: null,
      po_required: false,
      freeze_window_start: win.freeze_window_start,
      freeze_window_end: win.freeze_window_end,
      instant_freeze_stop: Boolean(win.instant_freeze_stop),
      bk_at: null,
      bk_remind_at: null,
      bk_transfer: false,
    }
  })

  return { sheet, slots: slots ?? [], rows }
}

function slotWithinAsOf(slot: SheetSlot, asOf?: string | null) {
  if (!asOf) return true
  return slotKey(slot.slot_time) <= asOf
}

/** Count editable cells still without a recorded reading (value / status / confirmed). */
export async function countMissingFridgeReadings(yard: string, date: string, asOf?: string | null) {
  const { sheet, rows, slots } = await loadSheetForFill(yard, date)
  if (!sheet) return { missing: 0, editable: 0, containers: 0, lastSlot: null as string | null }
  let missing = 0
  let editable = 0
  let lastSlot: string | null = null
  for (const slot of slots) {
    if (!slotWithinAsOf(slot, asOf)) continue
    lastSlot = slotKey(slot.slot_time)
    for (const row of rows) {
      if (slotCellKind(row, slot, date) !== 'editable') continue
      editable += 1
      if (isSlotMissing(row, slot, date)) missing += 1
    }
  }
  return { missing, editable, containers: rows.length, lastSlot }
}

async function fillEstimatedReadings(yard: string, date: string, asOf?: string | null) {
  const { sheet, rows, slots } = await loadSheetForFill(yard, date)
  if (!sheet) return { filled: 0, skippedNoSetPoint: 0, missingAfter: 0, editable: 0 }

  const payload: {
    fridge_log_id: string
    yard_code: string
    business_date: string
    slot_time: string
    value: number
    status: 'normal'
    is_estimated: true
    recorded_at: string
  }[] = []
  let skippedNoSetPoint = 0
  const now = new Date().toISOString()

  for (const row of rows) {
    for (const slot of slots) {
      if (!slotWithinAsOf(slot, asOf)) continue
      if (slotCellKind(row, slot, date) !== 'editable') continue
      if (row.broken) continue
      const reading = row.readings[slotKey(slot.slot_time)]
      const hasManual = Boolean(reading) && isReadingRecorded(reading) && !Boolean(reading?.isEstimated)
      if (hasManual) continue
      if (isReadingRecorded(reading)) continue
      if (row.set_point === null || row.set_point === undefined) {
        skippedNoSetPoint += 1
        continue
      }
      payload.push({
        fridge_log_id: row.id,
        yard_code: yard,
        business_date: date,
        slot_time: slot.slot_time,
        value: estimateFromSetPoint(Number(row.set_point)),
        status: 'normal',
        is_estimated: true,
        recorded_at: now,
      })
    }
  }

  if (payload.length > 0) {
    const admin = createAdminClient()
    for (let i = 0; i < payload.length; i += 200) {
      const chunk = payload.slice(i, i + 200)
      const { error } = await admin
        .from('temperature_readings')
        .upsert(chunk, { onConflict: 'fridge_log_id,business_date,slot_time' })
      if (error) throw error
    }
  }

  const after = await countMissingFridgeReadings(yard, date, asOf)
  return {
    filled: payload.length,
    skippedNoSetPoint,
    missingAfter: after.missing,
    editable: after.editable,
  }
}

/**
 * Fill blank editable cells from Set Point (same rules as「自動數據」).
 * Uses service role so closed days can still be repaired before re-archive / email.
 */
export async function fillEstimatedReadingsForDay(yard: string, date: string) {
  return fillEstimatedReadings(yard, date)
}

/** Fill blank editable cells only for slots at or before the interim cutoff. */
export async function fillEstimatedReadingsUpToAsOf(yard: string, date: string, asOf: string) {
  return fillEstimatedReadings(yard, date, asOf)
}

/** Refuse email / queue when internal sheet still has blank editable cells. */
export async function assertFridgeSheetCompleteForEmail(yard: string, date: string) {
  // Prefer session client path only for auth-facing errors; completeness uses admin load above.
  const supabase = createAdminClient()
  const { data: sheet } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: string }>()
  if (!sheet) return { ok: false as const, error: '搵唔到當日雪櫃表' }

  const { missing, editable, containers } = await countMissingFridgeReadings(yard, date)
  if (containers === 0) {
    return { ok: false as const, error: '當日冇雪櫃資料，唔可以寄空白電郵。' }
  }
  if (editable === 0) {
    return { ok: true as const, missing: 0, editable: 0 }
  }
  if (missing > 0) {
    return {
      ok: false as const,
      error: `雪櫃表未齊（尚欠 ${missing}/${editable} 格溫度），唔可以寄空白／未齊電郵。請先重新封存（會自動補估算）或人手補抄。`,
      missing,
      editable,
    }
  }
  return { ok: true as const, missing: 0, editable }
}
