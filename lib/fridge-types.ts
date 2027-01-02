export type ReadingStatus = 'normal' | 'alarm' | 'defrost' | 'not_visible' | 'tripped' | 'rotating_plug'

export const STATUS_LABELS: Record<ReadingStatus, string> = {
  normal: '正常',
  alarm: '警報',
  defrost: '溶雪',
  not_visible: '睇唔到',
  tripped: '跳掣',
  rotating_plug: '輪插',
}

export const STATUS_ORDER: ReadingStatus[] = ['normal', 'alarm', 'defrost', 'tripped', 'rotating_plug', 'not_visible']

export type Reading = {
  value: number | null
  status: ReadingStatus
  confirmed?: boolean
  isEstimated?: boolean
  /** Server timestamp for optimistic concurrency on cell save. */
  recordedAt?: string | null
}

export type SheetSlot = {
  slot_time: string
  label: string
  forced_label: string | null
  /** 過貨打凍櫃喺呢個時段顯示 NIL（通常 07:30、10:30） */
  nil_on_transfer?: boolean
}

export type FridgeRow = {
  id: string
  container_no: string
  customer_id: string
  customer_name: string
  set_point: number | null
  entry_date: string
  declared_entry_date: string | null
  entry_at: string
  entry_label: string | null
  exit_date: string | null
  exit_at: string | null
  exit_label: string | null
  freeze_start_label: string | null
  freeze_stop_at: string | null
  freeze_window_start: string | null
  freeze_window_end: string | null
  /** 客戶已開即時停凍：離場預設跟實離場時間，即使超時。 */
  instant_freeze_stop: boolean
  source: 'check_in' | 'transfer_freeze'
  isNewToday: boolean
  readings: Record<string, Reading>
  remark: string
  long_run: boolean
  /** 壞櫃：自動數據不估算，溫度必須人手輸入。 */
  broken: boolean
  po: string | null
  po_required: boolean
  bk_at: string | null
  bk_remind_at: string | null
  bk_transfer: boolean
}

/** 入場日期：只由今日起修改時用 declared_entry_date。 */
export function shownEntryDate(row: { entry_date: string; declared_entry_date?: string | null }) {
  return row.declared_entry_date ?? row.entry_date
}

/** 入場時間欄顯示：過貨打凍匯入一律「過貨」，唔顯示 08:00。 */
export function entryTimeLabel(row: {
  entry_label: string | null
  source?: 'check_in' | 'transfer_freeze' | string | null
  freeze_start_label?: string | null
}) {
  if (row.entry_label) return row.entry_label
  if (row.source === 'transfer_freeze' || row.freeze_start_label === '過貨') return '過貨'
  return null
}

export function isLongRun(customFields: unknown) {
  return !!customFields && typeof customFields === 'object' && (customFields as Record<string, unknown>).long_run === true
}

export function isBroken(customFields: unknown) {
  return !!customFields && typeof customFields === 'object' && (customFields as Record<string, unknown>).broken === true
}

export function poFromFields(customFields: unknown) {
  if (!customFields || typeof customFields !== 'object') return null
  const fields = customFields as Record<string, unknown>
  const raw = fields.po ?? fields.PO ?? fields.purchase_order
  if (raw === undefined || raw === null) return null
  const text = String(raw).trim()
  return text || null
}

export type CustomerOption = {
  id: string
  name: string
  po_required?: boolean
  po_requirement?: string | null
}

/** 入場客戶名單：VIP 按號碼 1→最尾，之後先係非 VIP。 */
export function compareCheckInCustomers(
  a: { name: string; is_vip?: boolean | null; vip_order?: number | null },
  b: { name: string; is_vip?: boolean | null; vip_order?: number | null },
) {
  const aVip = Boolean(a.is_vip)
  const bVip = Boolean(b.is_vip)
  if (aVip !== bVip) return aVip ? -1 : 1
  if (aVip && bVip) {
    const byOrder = (a.vip_order ?? 9999) - (b.vip_order ?? 9999)
    if (byOrder) return byOrder
  }
  return a.name.localeCompare(b.name, 'zh-HK')
}

export type SheetInfo = {
  status: 'open' | 'closed'
  /** True after a closed day is reopened, until it is closed again. */
  needs_pdf_regen?: boolean
  opening_fridge_count: number
  is_holiday: boolean
  business_status: 'NORMAL' | 'SHORTENED' | 'CLOSED'
  business_start: string | null
  business_end: string | null
  is_custom_schedule: boolean
  early_close_at: string | null
  early_close_reason: string | null
  operator_id: string | null
  operator_name: string | null
}

export type OperatorOption = { id: string; name: string }

export type ActionResult = {
  error?: string
  ok?: string
  needsConfirm?: boolean
  missing?: number
  lastSlot?: string | null
  asOf?: string
  /** True when another writer changed the same reading cell. */
  conflict?: boolean
  /** Latest recorded_at after a successful save_reading (ISO). */
  recordedAt?: string | null
}

export const NEW_CUSTOMER = '__new__'
