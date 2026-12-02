export type TransferDateMode = 'before' | 'today' | 'after'
export type TransferContainerType = 'reefer' | 'steel'
export type FreezeOption = 'freeze' | 'no_freeze'
export type TransferStatus = 'draft' | 'confirmed' | 'cancelled'

export const DATE_MODE_LABELS: Record<TransferDateMode, string> = {
  before: '之前',
  today: '今日',
  after: '之後',
}

export const CONTAINER_TYPE_LABELS: Record<TransferContainerType, string> = {
  reefer: '雪櫃',
  steel: '鐵櫃',
}

export const FREEZE_LABELS: Record<FreezeOption, string> = {
  freeze: '打凍',
  no_freeze: '唔打凍',
}

export const STATUS_LABELS: Record<TransferStatus, string> = {
  draft: '草稿',
  confirmed: '已確認',
  cancelled: '已取消',
}

export type TransferPair = {
  id: string
  pair_no: number
  laden_container_no: string | null
  laden_fridge_log_id: string | null
  empty_container_no: string | null
  freeze_choice: FreezeOption | null
  set_point: number | null
  empty_fridge_log_id: string | null
}

export type CargoTransfer = {
  transfer_id: string
  transfer_no: number
  yard_code: string
  customer_id: string | null
  customer_name: string
  transfer_date: string
  date_mode: TransferDateMode
  quantity: number
  container_type: TransferContainerType
  status: TransferStatus
  pairs: TransferPair[]
}

export type LadenCandidate = {
  id: string
  container_no: string
  customer_id: string
  customer_name: string
  set_point: number | null
}

export type TransferCustomerGroup = {
  customerId: string | null
  customerName: string
  pairs: { laden: string; empty: string }[]
  transferIds: string[]
}

const DATE_MODE_SORT: Record<TransferDateMode, number> = {
  today: 0,
  after: 1,
  before: 2,
}

const CONTAINER_TYPE_SORT: Record<TransferContainerType, number> = {
  reefer: 0,
  steel: 1,
}

/** Board order: 日期模式 → 櫃型 → 客戶 → 數量（對數） */
export function sortTransfersForBoard(transfers: CargoTransfer[]): CargoTransfer[] {
  return [...transfers].sort((a, b) => {
    const byMode = DATE_MODE_SORT[a.date_mode] - DATE_MODE_SORT[b.date_mode]
    if (byMode !== 0) return byMode
    const byType = CONTAINER_TYPE_SORT[a.container_type] - CONTAINER_TYPE_SORT[b.container_type]
    if (byType !== 0) return byType
    const byCustomer = a.customer_name.localeCompare(b.customer_name, 'zh-Hant')
    if (byCustomer !== 0) return byCustomer
    const byQty = a.quantity - b.quantity
    if (byQty !== 0) return byQty
    return a.transfer_no - b.transfer_no
  })
}

/** Group confirmed transfers for a day into per-customer letter sheets. */
export function groupTransfersByCustomer(transfers: CargoTransfer[]): TransferCustomerGroup[] {
  const map = new Map<string, TransferCustomerGroup>()
  for (const t of transfers) {
    if (t.status !== 'confirmed') continue
    const key = t.customer_id ?? `name:${t.customer_name}`
    const existing = map.get(key) ?? {
      customerId: t.customer_id,
      customerName: t.customer_name,
      pairs: [],
      transferIds: [],
    }
    existing.transferIds.push(t.transfer_id)
    for (const p of t.pairs) {
      if (!p.laden_container_no && !p.empty_container_no) continue
      existing.pairs.push({
        laden: p.laden_container_no ?? '',
        empty: p.empty_container_no ?? '',
      })
    }
    map.set(key, existing)
  }
  return [...map.values()].filter((g) => g.pairs.length > 0)
}
