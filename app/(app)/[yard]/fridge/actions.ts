'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CONTAINER_NO_HINT, isValidContainerNo, normalizeContainerNo } from '@/lib/container-no'
import { fmtDate, fmtTime, hkToday, ISO_DATE_RE, slotKey } from '@/lib/dates'
import { estimatesForMissingSlot } from '@/lib/fridge-estimate'
import { loadFridgeSheet } from '@/lib/fridge'
import { isBroken, NEW_CUSTOMER, STATUS_ORDER, type ActionResult, type ReadingStatus } from '@/lib/fridge-types'

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f-]{36}$/i

function dbError(error: { code?: string; message: string; details?: string | null }): ActionResult {
  console.error('[fridge] rpc failed', error.code, error.message, error.details)
  if (error.code === 'P0002' || error.message.startsWith('CONFLICT') || /CONFLICT/i.test(error.message)) {
    return {
      error: error.message.replace(/^CONFLICT:\s*/i, '') || '呢格已被其他人改過。',
      conflict: true,
    }
  }
  if (error.code === 'P0001' || error.code === '42501') return { error: error.message }
  if (error.code === '23505') {
    if (/client_mutation_id/i.test(error.message) || /client_mutation_id/i.test(error.details ?? '')) {
      return { error: '呢次抄溫重複提交，請再試一次。' }
    }
    return { error: '呢隻櫃已經在場。' }
  }
  if (error.code === '23503') {
    return { error: '呢個時段未開日或者時段無效，請確認今日已開日。' }
  }
  // Missing / mismatched RPC (often migration 046/051 not applied yet).
  if (error.code === 'PGRST202' || error.code === '42883') {
    return { error: '抄溫功能未更新，請管理員套用資料庫 migration（051_save_reading_reliable）。' }
  }
  const detail = [error.code, error.message].filter(Boolean).join(' · ')
  return { error: detail ? `操作失敗：${detail}` : '操作失敗，請再試。' }
}

function str(fd: FormData, key: string) {
  return String(fd.get(key) ?? '').trim()
}

function refresh(yard: string) {
  revalidatePath(`/${yard}/fridge`)
  revalidatePath(`/${yard}/fuel`)
  revalidatePath(`/${yard}/transfers`)
}

/** Yard write permission + open-sheet guard (no service-role bypass). */
async function requireWritableOpenSheet(
  supabase: Awaited<ReturnType<typeof createClient>>,
  yard: string,
  date?: string | null,
): Promise<ActionResult | null> {
  const { data: allowed } = await supabase.rpc('can_write_yard', { p_yard: yard })
  if (!allowed) return { error: '你冇權限修改呢個場。' }

  let sheetDate = date && ISO_DATE_RE.test(date) ? date : null
  if (!sheetDate) {
    const { data } = await supabase
      .from('daily_sheets')
      .select('business_date')
      .eq('yard_code', yard)
      .eq('status', 'open')
      .order('business_date', { ascending: false })
      .limit(1)
      .maybeSingle<{ business_date: string }>()
    if (!data) return { error: '呢個場未有未埋數日子，唔可以改。' }
    sheetDate = data.business_date
  }

  const { error } = await supabase.rpc('assert_sheet_open', { p_yard: yard, p_date: sheetDate })
  if (error) return dbError(error)
  return null
}

export async function openDay(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('open_day', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  const { error: prefillError } = await supabase.rpc('prefill_route', { p_yard: yard, p_date: date })
  if (prefillError) console.error('[fridge] route prefill failed', prefillError.code, prefillError.message)
  refresh(yard)
  revalidatePath(`/${yard}/routes`)
  return { ok: '已開日' }
}

export async function setDayHoliday(yard: string, date: string, holiday: boolean): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_day_holiday', { p_yard: yard, p_date: date, p_holiday: holiday })
  if (error) return dbError(error)
  refresh(yard)
  revalidatePath(`/${yard}/readings`)
  revalidatePath(`/${yard}/routes`)
  return { ok: holiday ? '已設為假期時間表' : '已還原平日時間表' }
}

export async function setSheetOperator(yard: string, date: string, operatorId: string | null): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (operatorId !== null && !UUID_RE.test(operatorId)) return { error: '使用者唔啱。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_sheet_operator', {
    p_yard: yard,
    p_date: date,
    p_operator: operatorId,
  })
  if (error) return dbError(error)
  refresh(yard)
  revalidatePath(`/${yard}/closing`)
  return { ok: data ? `使用者：${data}` : '已清除使用者' }
}

export async function setEarlyClose(
  yard: string,
  date: string,
  time: string | null,
  reason: string,
): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (time !== null && !TIME_RE.test(time)) return { error: '時間格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_early_close', {
    p_yard: yard,
    p_date: date,
    p_time: time,
    p_reason: reason.slice(0, 50),
  })
  if (error) return dbError(error)
  refresh(yard)
  revalidatePath(`/${yard}/readings`)
  revalidatePath(`/${yard}/routes`)
  return { ok: time ? `已設定 ${time} 提早收工` : '已取消提早收工' }
}

async function ensureManualCustomer(name: string, userId: string): Promise<{ id?: string; error?: string }> {
  const admin = createAdminClient()
  const { data: existing, error: findError } = await admin
    .from('customers')
    .select('id, is_active')
    .eq('name', name)
    .maybeSingle<{ id: string; is_active: boolean }>()
  if (findError) {
    console.error('[fridge] customer lookup failed', findError.code, findError.message)
    return { error: '操作失敗，請再試。' }
  }
  if (existing) {
    if (!existing.is_active) {
      await admin.from('customers').update({ is_active: true, updated_by: userId }).eq('id', existing.id)
    }
    return { id: existing.id }
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    const shortCode = `M${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`
    const { data, error } = await admin
      .from('customers')
      .insert({ name, short_code: shortCode, is_vip: false, created_by: userId, updated_by: userId })
      .select('id')
      .single<{ id: string }>()
    if (data) return { id: data.id }
    if (error?.code !== '23505') {
      console.error('[fridge] customer insert failed', error?.code, error?.message)
      return { error: '新增客戶失敗，請再試。' }
    }
  }
  return { error: '新增客戶失敗，請再試。' }
}

export async function checkContainerNo(yard: string, raw: string): Promise<ActionResult> {
  await requireUser()
  const containerNo = normalizeContainerNo(raw)
  if (!containerNo) return {}
  if (!isValidContainerNo(containerNo)) return { error: CONTAINER_NO_HINT }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('internal_fridge_logs')
    .select('id')
    .eq('yard_code', yard)
    .eq('container_no', containerNo)
    .is('exit_date', null)
    .limit(1)
  if (error) return dbError(error)
  if (data && data.length > 0) return { error: '呢隻櫃已經在場。' }
  return { ok: '櫃號可以用' }
}

export async function checkIn(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  const session = await requireUser()
  const yard = str(fd, 'yard')
  const date = str(fd, 'date')
  const containerNo = normalizeContainerNo(str(fd, 'container_no'))
  let customerId = str(fd, 'customer_id')
  const manualName = str(fd, 'customer_name').replace(/\s+/g, ' ').slice(0, 40)
  const setPointRaw = str(fd, 'set_point')
  const isTransfer = str(fd, 'entry_label') === '過貨'
  const entryTime = isTransfer ? '00:00' : str(fd, 'entry_time')
  const entryDate = str(fd, 'entry_date') || date
  const po = str(fd, 'po').trim().slice(0, 60)
  const isManual = customerId === NEW_CUSTOMER

  if (!ISO_DATE_RE.test(date) || !ISO_DATE_RE.test(entryDate)) return { error: '日期格式唔啱。' }
  {
    const diffDays = (Date.parse(date) - Date.parse(entryDate)) / 86_400_000
    if (diffDays < 0 || diffDays > 7) return { error: '入場日期只可以揀過去 7 日內。' }
  }
  if (!isValidContainerNo(containerNo)) return { error: CONTAINER_NO_HINT }
  if (isManual ? !manualName : !UUID_RE.test(customerId)) return { error: isManual ? '請輸入客戶名稱。' : '請揀客戶。' }
  if (!TIME_RE.test(entryTime)) return { error: '請輸入入場時間。' }
  const wantsBk = str(fd, 'bk_on') === '1'
  const bkTransfer = str(fd, 'bk_transfer') === '1'
  let bkIso: string | null = null
  if (wantsBk) {
    const ts = bkTimestamp(str(fd, 'bk_date'), str(fd, 'bk_time'))
    if ('error' in ts) return { error: `設定 BK：${ts.error}` }
    bkIso = ts.iso
  }
  let setPoint: number | null = null
  if (setPointRaw) {
  setPoint = Number(setPointRaw)
  if (!Number.isFinite(setPoint) || setPoint < -40 || setPoint > 40) return { error: 'Set Point 要喺 -40 至 40 之間。' }
  }

  if (isManual) {
    if (session.role === 'readonly') return { error: '只讀帳戶唔可以入場。' }
    const created = await ensureManualCustomer(manualName, session.user.id)
    if (!created.id) return { error: created.error }
    customerId = created.id
    revalidatePath('/settings/customers')
  }

  const supabase = await createClient()
  const { data: logId, error } = await supabase.rpc('check_in', {
    p_yard: yard,
    p_date: date,
    p_container_no: containerNo,
    p_customer_id: customerId,
    p_set_point: setPoint,
    p_entry_time: entryTime,
    p_entry_date: entryDate,
    p_entry_label: isTransfer ? '過貨' : null,
  })
  if (error) return dbError(error)

  let savedLogId = typeof logId === 'string' ? logId : null
  if ((po || bkIso) && !savedLogId) {
    const { data: log } = await supabase
      .from('internal_fridge_logs')
      .select('id')
      .eq('yard_code', yard)
      .eq('container_no', containerNo)
      .is('exit_date', null)
      .order('entry_at', { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string }>()
    savedLogId = log?.id ?? null
  }

  let poNote = ''
  if (po) {
    const { error: poError } = savedLogId
      ? await supabase.rpc('save_log_po', { p_log_id: savedLogId, p_po: po, p_date: date })
      : { error: true }
    poNote = poError ? '（P.O 未能寫入，請喺雪櫃表再填）' : ''
  }

  let bkNote = ''
  if (bkIso) {
    const { error: bkError } = savedLogId
      ? await supabase
          .from('internal_fridge_logs')
          .update({ bk_at: bkIso, bk_remind_at: bkIso, bk_transfer: bkTransfer, updated_by: session.user.id })
          .eq('id', savedLogId)
      : { error: true }
    bkNote = bkError ? '（設定 BK 未能設定，請喺「⋯」再設定）' : `，已設定${bkTransfer ? '過貨' : ' BK'}`
  }
  refresh(yard)
  return { ok: `${containerNo} 已入場${bkNote}${poNote}` }
}

export async function checkOut(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireUser()
  const yard = str(fd, 'yard')
  const logId = str(fd, 'log_id')
  const date = str(fd, 'date')
  const exitTime = str(fd, 'exit_time')
  if (!UUID_RE.test(logId) || !ISO_DATE_RE.test(date)) return { error: '資料唔齊。' }
  if (!TIME_RE.test(exitTime)) return { error: '請輸入離場時間。' }
  const freezeStop = str(fd, 'freeze_stop_time')
  if (freezeStop && !TIME_RE.test(freezeStop)) return { error: '停凍時間格式唔啱。' }

  const supabase = await createClient()
  const isEdit = str(fd, 'mode') === 'edit'
  if (isEdit) {
    const { error: undoError } = await supabase.rpc('undo_check_out', { p_log_id: logId })
    if (undoError) return dbError(undoError)
  }
  const { error } = await supabase.rpc('check_out', {
    p_log_id: logId,
    p_date: date,
    p_exit_time: exitTime,
    p_exit_label: str(fd, 'exit_label').slice(0, 20),
  p_freeze_stop_time: freezeStop || null,
  })
  if (error) return dbError(error)
  const { error: bkError } = await supabase
    .from('internal_fridge_logs')
    .update({ bk_at: null, bk_remind_at: null, bk_transfer: false })
    .eq('id', logId)
  if (bkError) console.error('[fridge] clear bk failed', bkError.code, bkError.message)
  refresh(yard)
  return { ok: isEdit ? '離場時間已更新' : '已離場' }
}

export async function undoCheckOut(yard: string, logId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(logId)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('undo_check_out', { p_log_id: logId })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已取消離場' }
}

export async function changeEntryDate(input: {
  yard: string
  logId: string
  date: string
  newDate: string
  newTime: string
  backfill: boolean
  transfer?: boolean
}): Promise<ActionResult> {
  const session = await requireUser()
  const { yard, logId, date, newDate, newTime, backfill } = input
  if (!UUID_RE.test(logId) || !ISO_DATE_RE.test(date) || !ISO_DATE_RE.test(newDate)) {
    return { error: '資料唔齊。' }
  }
  if (!TIME_RE.test(newTime)) return { error: '入場時間格式唔啱。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('change_entry_date', {
    p_log_id: logId,
    p_date: date,
    p_new_date: newDate,
    p_backfill: backfill,
    p_new_time: newTime,
  })
  if (error) return dbError(error)
  if (typeof input.transfer === 'boolean') {
    const { error: labelError } = await supabase
      .from('internal_fridge_logs')
      .update({ entry_label: input.transfer ? '過貨' : null, updated_by: session.user.id })
      .eq('id', logId)
    if (labelError) return dbError(labelError)
  }
  refresh(yard)
  revalidatePath(`/${yard}/readings`)
  const filled = Number(data ?? 0)
  return { ok: backfill && filled > 0 ? `已改入場日期及時間，補咗 ${filled} 格 Set Point 溫度` : '已改入場日期及時間' }
}

export async function deleteCheckIn(yard: string, logId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(logId)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('delete_check_in', { p_log_id: logId })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已刪除入場紀錄' }
}

export async function saveReading(input: {
  logId: string
  date: string
  slot: string
  value: number | null
  status: ReadingStatus
  mutationId: string
  expectedRecordedAt?: string | null
  force?: boolean
}): Promise<ActionResult> {
  await requireUser()
  const { logId, date, slot, value, status, mutationId, expectedRecordedAt = null, force = false } = input
  if (!UUID_RE.test(logId) || !UUID_RE.test(mutationId) || !ISO_DATE_RE.test(date) || !TIME_RE.test(slot)) {
    return { error: '資料唔齊。' }
  }
  if (!STATUS_ORDER.includes(status)) return { error: '狀態唔啱。' }
  if (value !== null && (!Number.isFinite(value) || value < -40 || value > 40)) {
    return { error: '溫度要喺 -40 至 40 之間。' }
  }

  const supabase = await createClient()
  // If the client never saw a version, do not optimistic-lock (avoids false conflicts on estimated cells).
  const allowWrite = force || expectedRecordedAt == null
  const args = {
    p_log_id: logId,
    p_date: date,
    p_slot: slot,
    p_value: value,
    p_status: status,
    p_client_mutation_id: mutationId,
    p_expected_recorded_at: expectedRecordedAt,
    p_force: allowWrite,
  }
  let { data, error } = await supabase.rpc('save_reading', args)

  // Pre-046 DB only has the 6-arg signature; retry without concurrency args.
  if (error && (error.code === 'PGRST202' || error.code === '42883')) {
    console.warn('[fridge] save_reading concurrency args unsupported; falling back', error.message)
    const legacy = await supabase.rpc('save_reading', {
      p_log_id: logId,
      p_date: date,
      p_slot: slot,
      p_value: value,
      p_status: status,
      p_client_mutation_id: mutationId,
    })
    data = legacy.data
    error = legacy.error
  }

  if (error) return dbError(error)

  return { ok: 'saved', recordedAt: (data as string | null) ?? null }
}

export async function generateFloatingData(
  yard: string,
  date: string,
  items: Array<{ logId: string; slot: string; value: number }>
): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!items.length) return { ok: '沒有需要填入的空白欄位。' }

  const supabase = await createClient()
  const blocked = await requireWritableOpenSheet(supabase, yard, date)
  if (blocked) return blocked

  const screened = await excludeBrokenCabinets(supabase, items)
  if (screened.error) return screened.error
  const work = screened.items
  const brokenNote = screened.skipped > 0 ? ` ${screened.skipped} 隻壞櫃未估算，請人手輸入溫度。` : ''
  if (!work.length) {
    return { ok: screened.skipped > 0 ? '壞櫃不會估算，請人手輸入溫度。' : '沒有需要填入的空白欄位。' }
  }

  // Prefer RPC when available (assert + estimated upsert); fall back to guarded client upsert.
  const rpc = await supabase.rpc('generate_floating_readings', {
    p_yard: yard,
    p_date: date,
    p_items: work.map((item) => ({
      log_id: item.logId,
      slot: item.slot,
      value: item.value,
    })),
  })
  if (!rpc.error) {
    refresh(yard)
    revalidatePath(`/${yard}/fridge`)
    revalidatePath(`/${yard}/readings`)
    const count = Number(rpc.data ?? 0)
    return {
      ok:
        count > 0
          ? `已成功根據 Set Point 為空白欄位填入 ${count} 個估算溫度。${brokenNote}`
          : `現時所有欄位皆有人手輸入數據，未有覆蓋任何資料。${brokenNote}`,
    }
  }
  if (rpc.error.code !== 'PGRST202' && rpc.error.code !== '42883') {
    return dbError(rpc.error)
  }

  // 1. Double-check live database to fetch ALL existing readings for these logs
  const logIds = Array.from(new Set(work.map((i) => i.logId)))

  const dbReadingsRes = await supabase
    .from('temperature_readings')
    .select('fridge_log_id, slot_time, value, status, confirmed_normal, is_estimated')
    .eq('business_date', date)
    .in('fridge_log_id', logIds)

  if (dbReadingsRes.error) return dbError(dbReadingsRes.error)

  // 2. Identify manual readings (numeric values, non-normal statuses, confirmed normal, or non-estimated)
  const manualSet = new Set<string>()
  for (const r of dbReadingsRes.data ?? []) {
    const keyShort = slotKey(r.slot_time)
    const isManual =
      (r.value !== null || r.status !== 'normal' || Boolean(r.confirmed_normal)) && !Boolean(r.is_estimated)

    if (isManual) {
      manualSet.add(`${r.fridge_log_id}_${keyShort}`)
      manualSet.add(`${r.fridge_log_id}_${r.slot_time}`)
    }
  }

  // 3. Strictly filter out any item that has a manual reading in database
  const safeItems = work.filter((item) => {
    const keyShort = slotKey(item.slot)
    if (manualSet.has(`${item.logId}_${keyShort}`) || manualSet.has(`${item.logId}_${item.slot}`)) {
      return false
    }
    return true
  })

  if (!safeItems.length) {
    return { ok: `現時所有欄位皆有人手輸入數據，未有覆蓋任何資料。${brokenNote}` }
  }

  const payload = safeItems.map((item) => ({
    fridge_log_id: item.logId,
    yard_code: yard,
    business_date: date,
    slot_time: item.slot,
    value: item.value,
    status: 'normal',
    is_estimated: true,
    recorded_at: new Date().toISOString(),
  }))

  const { error } = await supabase
    .from('temperature_readings')
    .upsert(payload, { onConflict: 'fridge_log_id,business_date,slot_time' })

  if (error) return dbError(error)

  refresh(yard)
  revalidatePath(`/${yard}/fridge`)
  revalidatePath(`/${yard}/readings`)
  return { ok: `已成功根據 Set Point 為空白欄位填入 ${safeItems.length} 個估算溫度。${brokenNote}` }
}

async function excludeBrokenCabinets(
  supabase: Awaited<ReturnType<typeof createClient>>,
  items: Array<{ logId: string; slot: string; value: number }>,
): Promise<{ items: typeof items; skipped: number; error?: ActionResult }> {
  const logIds = Array.from(new Set(items.map((item) => item.logId)))
  const { data, error } = await supabase.from('internal_fridge_logs').select('id, custom_fields').in('id', logIds)
  if (error) return { items, skipped: 0, error: dbError(error) }
  const broken = new Set((data ?? []).filter((row) => isBroken(row.custom_fields)).map((row) => row.id))
  if (!broken.size) return { items, skipped: 0 }
  return { items: items.filter((item) => !broken.has(item.logId)), skipped: broken.size }
}

export async function confirmSlotNormal(yard: string, date: string, slot: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date) || !TIME_RE.test(slot)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const blocked = await requireWritableOpenSheet(supabase, yard, date)
  if (blocked) return blocked

  const today = hkToday()
  const now = fmtTime(new Date().toISOString())
  if (date > today || (date === today && slot > now)) {
    return { error: `未到 ${slot}，唔可以預先填入。` }
  }

  const { data: day, error: dayError } = await supabase
    .from('daily_sheets')
    .select('closed_all_day, typhoon, typhoon_off_time')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ closed_all_day: boolean; typhoon: 'none' | 'partial' | 'full'; typhoon_off_time: string | null }>()
  if (dayError) return dbError(dayError)
  if (
    day?.closed_all_day ||
    day?.typhoon === 'full' ||
    (day?.typhoon === 'partial' && day.typhoon_off_time != null && slot >= slotKey(day.typhoon_off_time))
  ) {
    return { error: '呢個時段唔使抄溫。' }
  }

  const sheet = await loadFridgeSheet(yard, date)
  if (!sheet.sheet) return { error: '搵唔到當日雪櫃表。' }
  const sheetSlot = sheet.slots.find((s) => slotKey(s.slot_time) === slot)
  if (!sheetSlot) return { error: '冇呢個抄溫時段。' }
  if (sheetSlot.forced_label) return { error: `${slot} 已標「${sheetSlot.forced_label}」，唔使抄溫。` }

  const { items, skippedNoSetPoint, skippedBroken } = estimatesForMissingSlot(sheet.rows, sheetSlot, date)
  if (!items.length) {
    const held = [
      skippedBroken > 0 ? `${skippedBroken} 隻壞櫃不會估算，請人手輸入溫度` : '',
      skippedNoSetPoint > 0 ? `${skippedNoSetPoint} 隻櫃未有 Set Point，保持空白` : '',
    ].filter(Boolean)
    return { ok: held.length ? `${slot} ${held.join('。')}。` : `${slot} 冇未抄嘅櫃` }
  }

  const filled = await generateFloatingData(yard, date, items)
  if (filled.error) return filled
  if (filled.ok?.includes('未有覆蓋')) return filled
  const extra = [
    skippedNoSetPoint > 0 ? `${skippedNoSetPoint} 隻未有 Set Point，保持空白。` : '',
    skippedBroken > 0 ? `${skippedBroken} 隻壞櫃未估算，請人手輸入溫度。` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return { ok: `${slot} 已為未抄櫃填入自動數據。${extra ? ` ${extra}` : ''}` }
}

export async function updateSetPoint(logId: string, setPoint: number | null): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(logId)) return { error: '資料唔齊。' }
  if (setPoint !== null && (!Number.isFinite(setPoint) || setPoint < -40 || setPoint > 40)) {
    return { error: 'Set Point 要喺 -40 至 40 之間。' }
  }
  const supabase = await createClient()
  const { error } = await supabase.rpc('update_set_point', { p_log_id: logId, p_set_point: setPoint })
  if (error) return dbError(error)
  return { ok: 'saved' }
}

export async function saveRemark(input: {
  logId: string
  date: string
  remark: string
  yard?: string
}): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(input.logId) || !ISO_DATE_RE.test(input.date)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const remark = input.remark.trim().slice(0, 200)
  const { error } = await supabase.rpc('save_remark', {
    p_log_id: input.logId,
    p_date: input.date,
    p_remark: remark,
  })
  if (error) return dbError(error)
  // An empty row means "cleared from this day on". The previous function deleted the row,
  // which would let yesterday's remark carry forward again.
  if (!remark) {
    const { data: log } = await supabase
      .from('internal_fridge_logs')
      .select('yard_code')
      .eq('id', input.logId)
      .maybeSingle<{ yard_code: string }>()
    if (log) {
      const { error: clearError } = await supabase.from('fridge_daily_notes').upsert(
        {
          fridge_log_id: input.logId,
          yard_code: log.yard_code,
          business_date: input.date,
          remark: '',
          updated_at: new Date().toISOString(),
          updated_by: session.user.id,
        },
        { onConflict: 'fridge_log_id,business_date' },
      )
      if (clearError) return dbError(clearError)
    }
  }
  if (input.yard) {
    refresh(input.yard)
    revalidatePath(`/${input.yard}/routes`)
  }
  return { ok: 'saved' }
}

export async function setLongRun(input: {
  yard: string
  logId: string
  on: boolean
  date?: string
}): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(input.logId)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const { data: log } = await supabase
    .from('internal_fridge_logs')
    .select('yard_code, custom_fields')
    .eq('id', input.logId)
    .maybeSingle<{ yard_code: string; custom_fields: Record<string, unknown> | null }>()
  if (!log) return { error: '搵唔到呢隻櫃。' }
  if (log.yard_code !== input.yard) return { error: '場地唔啱。' }
  const blocked = await requireWritableOpenSheet(supabase, log.yard_code, input.date)
  if (blocked) return blocked

  // User-scoped update (RLS) so only writers can change; merge preserves other custom_fields keys.
  const { error } = await supabase
    .from('internal_fridge_logs')
    .update({
      custom_fields: { ...(log.custom_fields ?? {}), long_run: input.on },
      updated_by: session.user.id,
    })
    .eq('id', input.logId)
  if (error) return dbError(error)
  refresh(log.yard_code)
  revalidatePath(`/${log.yard_code}/routes`)
  return { ok: input.on ? '已設為長打' : '已取消長打' }
}

export async function setBroken(input: {
  yard: string
  logId: string
  on: boolean
  date?: string
}): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(input.logId)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const { data: log } = await supabase
    .from('internal_fridge_logs')
    .select('yard_code, custom_fields')
    .eq('id', input.logId)
    .maybeSingle<{ yard_code: string; custom_fields: Record<string, unknown> | null }>()
  if (!log) return { error: '搵唔到呢隻櫃。' }
  if (log.yard_code !== input.yard) return { error: '場地唔啱。' }
  const blocked = await requireWritableOpenSheet(supabase, log.yard_code, input.date)
  if (blocked) return blocked

  const { error } = await supabase
    .from('internal_fridge_logs')
    .update({
      custom_fields: { ...(log.custom_fields ?? {}), broken: input.on },
      updated_by: session.user.id,
    })
    .eq('id', input.logId)
  if (error) return dbError(error)
  refresh(log.yard_code)
  revalidatePath(`/${log.yard_code}/routes`)
  return { ok: input.on ? '已設為壞櫃，請人手輸入溫度' : '已取消壞櫃' }
}

export async function savePo(input: {
  yard: string
  logId: string
  po: string
  date: string
}): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(input.logId) || !ISO_DATE_RE.test(input.date)) return { error: '資料唔齊。' }
  const po = input.po.trim().slice(0, 60)
  const supabase = await createClient()

  const { data: log } = await supabase
    .from('internal_fridge_logs')
    .select('yard_code, customer_id, entry_date, exit_date, custom_fields')
    .eq('id', input.logId)
    .maybeSingle<{
      yard_code: string
      customer_id: string
      entry_date: string
      exit_date: string | null
      custom_fields: Record<string, unknown> | null
    }>()
  if (!log) return { error: '搵唔到呢隻櫃。' }
  if (log.yard_code !== input.yard) return { error: '場地唔啱。' }

  const { data: allowed } = await supabase.rpc('can_write_yard', { p_yard: log.yard_code })
  if (!allowed) return { error: '你冇權限修改呢個場。' }

  const { data: sheet } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', log.yard_code)
    .eq('business_date', input.date)
    .maybeSingle<{ status: 'open' | 'closed' }>()
  if (!sheet) return { error: `${fmtDate(input.date)} 未開日` }
  if (sheet.status === 'closed' && session.role !== 'admin') {
    return { error: `${fmtDate(input.date)} 已經埋數，只有管理員可以改 P.O` }
  }
  if (input.date < log.entry_date || (log.exit_date != null && input.date > log.exit_date)) {
    return { error: `呢隻櫃喺 ${fmtDate(input.date)} 唔在場` }
  }

  const fields: Record<string, unknown> = { ...(log.custom_fields ?? {}) }
  if (po) fields.po = po
  else delete fields.po

  const { data: updated, error } = await supabase
    .from('internal_fridge_logs')
    .update({ custom_fields: fields, updated_at: new Date().toISOString(), updated_by: session.user.id })
    .eq('id', input.logId)
    .select('id')
    .maybeSingle<{ id: string }>()
  if (error) return dbError(error)
  if (!updated) return { error: '你冇權限修改呢個場。' }

  if (sheet.status === 'closed') {
    const { error: rebuildError } = await supabase.rpc('rebuild_customer_fridge_logs', {
      p_yard: log.yard_code,
      p_date: input.date,
      p_customer_id: log.customer_id,
    })
    if (rebuildError && rebuildError.code !== 'PGRST202' && rebuildError.code !== '42883') {
      console.error('[fridge] rebuild after po', rebuildError.code, rebuildError.message)
    }
    await supabase
      .from('daily_sheets')
      .update({ needs_pdf_regen: true })
      .eq('yard_code', log.yard_code)
      .eq('business_date', input.date)
  }

  refresh(input.yard)
  revalidatePath(`/${input.yard}/documents`)
  return { ok: 'saved' }
}

async function writeBk(
  logId: string,
  patch: { bk_at?: string | null; bk_remind_at: string | null; bk_transfer?: boolean },
  date?: string,
): Promise<ActionResult | null> {
  const session = await requireUser()
  if (!UUID_RE.test(logId)) return { error: '資料唔齊。' }
  const supabase = await createClient()
  const { data: log } = await supabase
    .from('internal_fridge_logs')
    .select('yard_code, exit_date')
    .eq('id', logId)
    .maybeSingle<{ yard_code: string; exit_date: string | null }>()
  if (!log) return { error: '搵唔到呢隻櫃。' }
  if (log.exit_date && patch.bk_remind_at) return { error: '呢隻櫃已經離場。' }
  const blocked = await requireWritableOpenSheet(supabase, log.yard_code, date)
  if (blocked) return blocked

  const { error } = await supabase
    .from('internal_fridge_logs')
    .update({ ...patch, updated_by: session.user.id })
    .eq('id', logId)
  if (error) return dbError(error)
  refresh(log.yard_code)
  return null
}

function bkTimestamp(date: string, time: string): { iso: string; timeLabel: string } | { error: string } {
  if (!ISO_DATE_RE.test(date)) return { error: '請揀走櫃日期。' }
  const hasTime = TIME_RE.test(time)
  if (time && !hasTime) return { error: '提示時間格式唔啱。' }
  // No time chosen → default afternoon 18:00 (avoid immediate BK popup at 00:00).
  const useTime = hasTime ? time : '18:00'
  const at = new Date(`${date}T${useTime}:00+08:00`)
  if (Number.isNaN(at.getTime())) return { error: '日期格式唔啱。' }
  if (at.getTime() < Date.now() - 60_000) {
    return {
      error: hasTime
        ? '提示時間已過，請揀遲啲嘅時間。'
        : '預設提示 18:00 已過，請揀明日或自訂時間。',
    }
  }
  if (at.getTime() > Date.now() + 60 * 86_400_000) return { error: '走櫃日期唔可以超過 60 日後。' }
  return { iso: at.toISOString(), timeLabel: useTime }
}

export async function setBk(input: {
  logId: string
  date: string
  time: string
  transfer?: boolean
}): Promise<ActionResult> {
  const ts = bkTimestamp(input.date, input.time)
  if ('error' in ts) return ts
  const transfer = input.transfer === true
  const failed = await writeBk(
    input.logId,
    { bk_at: ts.iso, bk_remind_at: ts.iso, bk_transfer: transfer },
    input.date,
  )
  const when = transfer ? '過貨' : ts.timeLabel ? `BK ${ts.timeLabel}` : 'BK'
  return failed ?? { ok: `已設定 ${when}` }
}

export async function cancelBk(logId: string, date?: string): Promise<ActionResult> {
  const failed = await writeBk(logId, { bk_at: null, bk_remind_at: null, bk_transfer: false }, date)
  return failed ?? { ok: '已取消 BK 預約' }
}

export async function snoozeBk(logId: string, date?: string): Promise<ActionResult> {
  const next = new Date(Date.now() + 10 * 60_000).toISOString()
  const failed = await writeBk(logId, { bk_remind_at: next }, date)
  return failed ?? { ok: '10 分鐘後再提醒' }
}
