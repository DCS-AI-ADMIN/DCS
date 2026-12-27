export type FuelEntryType = 'refill' | 'consumption' | 'adjustment' | 'variance'

export const FUEL_ENTRY_LABELS: Record<FuelEntryType, string> = {
  consumption: '用油',
  refill: '入油',
  adjustment: '調整',
  variance: '順差',
}

/** UI only exposes 用油／入油. */
export const FUEL_FORM_ENTRY_TYPES: FuelEntryType[] = ['consumption', 'refill']

export type FuelPartyKind = 'supplier' | 'equipment_company' | 'equipment' | 'refill_target'

/** Only this 入油設備 updates the large-tank (油缸) balance. */
export const FUEL_MAIN_TANK_NAME = '大油缸'

export type FuelParty = {
  id: string
  kind: FuelPartyKind
  name: string
  is_default: boolean
  /** Yards where this party is suggested; used for equipment / refill_target. */
  yard_codes: string[]
}

/** Short yard label for badges (葵涌港龍 → 葵涌). */
export function formatYardShortName(name: string) {
  return name.replace('港龍', '')
}

/** Yard-scoped masters: 用油設備 + 入油設備. */
export function fuelPartyCoversYard(party: Pick<FuelParty, 'kind' | 'yard_codes'>, yard: string) {
  if (party.kind !== 'equipment' && party.kind !== 'refill_target') return true
  const codes = party.yard_codes ?? []
  if (codes.length === 0) return true
  return codes.includes(yard)
}

/** 入油 into 大油缸 (or empty legacy) counts toward 油缸結餘. */
export function refillAffectsTank(target: string | null | undefined) {
  const t = target?.trim()
  return !t || t === FUEL_MAIN_TANK_NAME
}

export const FUEL_PARTY_KIND_LABELS: Record<FuelPartyKind, string> = {
  supplier: '供應商',
  equipment_company: '用油公司',
  equipment: '設備',
  refill_target: '入油設備',
}

export type FuelLog = {
  fuel_log_id: string
  fuel_log_no: number
  day_seq: number
  entry_type: FuelEntryType
  meter_delta: number
  tank_delta: number
  company_name: string
  equipment_label: string | null
  hour_meter: number | null
  event_time: string | null
  vehicle_plate: string | null
  supplier_name: string | null
  equipment_company: string | null
  variance_target: number | null
  variance_base: number | null
  note: string | null
  refill_target: string | null
  affects_tank: boolean
}

export type FuelBalance = {
  opening_meter: number
  opening_tank: number
  closing_meter: number | null
  closing_tank: number | null
}

/** Display fuel quantities without decimals (油錶／油缸／機鐘／順差). */
export function formatFuelQty(value: number | null | undefined, empty = '—') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return empty
  return Math.round(Number(value)).toLocaleString('en-HK')
}

export function formatFuelDelta(value: number | null | undefined, empty = '—') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return empty
  const n = Math.round(Number(value))
  if (n > 0) return `+${n.toLocaleString('en-HK')}`
  return n.toLocaleString('en-HK')
}

/** PDF／列表：車牌/機鐘欄 */
export function formatFuelPlateOrHour(log: FuelLog) {
  if (log.entry_type === 'refill') {
    const target = log.refill_target?.trim() || ''
    // Non-tank targets (發電機…) show in 車牌/機鐘; 大油缸 keeps truck plate.
    if (target && target !== FUEL_MAIN_TANK_NAME) return target
    return log.vehicle_plate?.trim() || ''
  }
  if (log.entry_type === 'consumption') {
    const equip = log.equipment_label?.trim() || ''
    const hour = log.hour_meter == null ? '' : String(Math.round(Number(log.hour_meter)))
    if (equip && hour) return `${equip} (${hour})`
    return equip || hour
  }
  return ''
}

/** Tank deltas that count toward 大油缸結餘. */
export function tankDeltaForBalance(log: Pick<FuelLog, 'tank_delta' | 'affects_tank'>) {
  if (log.affects_tank === false) return 0
  return Number(log.tank_delta) || 0
}

/** 油缸結餘低於此數時，油表頁會紅色閃爍提示。 */
export const FUEL_TANK_LOW_THRESHOLD = 500

/** 當日油缸結餘：開市油缸 + 計入大油缸嘅變動。 */
export function fuelClosingTank(
  balance: Pick<FuelBalance, 'opening_tank'> | null | undefined,
  logs: Pick<FuelLog, 'tank_delta' | 'affects_tank'>[],
) {
  const openingTank = balance?.opening_tank ?? 0
  return openingTank + logs.reduce((sum, log) => sum + tankDeltaForBalance(log), 0)
}
