export type FuelEntryType = 'refill' | 'consumption' | 'adjustment' | 'variance'

export const FUEL_ENTRY_LABELS: Record<FuelEntryType, string> = {
  consumption: '用油',
  refill: '入油',
  adjustment: '調整',
  variance: '順差',
}

/** UI only exposes 用油／入油. */
export const FUEL_FORM_ENTRY_TYPES: FuelEntryType[] = ['consumption', 'refill']

export type FuelPartyKind = 'supplier' | 'equipment_company' | 'equipment'

export type FuelParty = {
  id: string
  kind: FuelPartyKind
  name: string
  is_default: boolean
  /** Yards where this party is suggested; used for equipment (葵涌/青衣). */
  yard_codes: string[]
}

/** Short yard label for badges (葵涌港龍 → 葵涌). */
export function formatYardShortName(name: string) {
  return name.replace('港龍', '')
}

/** True when equipment is available at the given yard (empty = both). */
export function fuelPartyCoversYard(party: Pick<FuelParty, 'kind' | 'yard_codes'>, yard: string) {
  if (party.kind !== 'equipment') return true
  const codes = party.yard_codes ?? []
  if (codes.length === 0) return true
  return codes.includes(yard)
}

export const FUEL_PARTY_KIND_LABELS: Record<FuelPartyKind, string> = {
  supplier: '供應商',
  equipment_company: '用油公司',
  equipment: '設備',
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
  if (log.entry_type === 'refill') return log.vehicle_plate?.trim() || ''
  if (log.entry_type === 'consumption') {
    const equip = log.equipment_label?.trim() || ''
    const hour = log.hour_meter == null ? '' : String(Math.round(Number(log.hour_meter)))
    if (equip && hour) return `${equip} (${hour})`
    return equip || hour
  }
  return ''
}
