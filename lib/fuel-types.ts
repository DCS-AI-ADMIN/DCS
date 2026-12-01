export type FuelEntryType = 'refill' | 'consumption' | 'adjustment' | 'variance'

export const FUEL_ENTRY_LABELS: Record<FuelEntryType, string> = {
  consumption: '用油',
  refill: '入油',
  adjustment: '調整',
  variance: '順差',
}

export type FuelParty = {
  id: string
  kind: 'supplier' | 'equipment_company'
  name: string
  is_default: boolean
}

export type FuelLog = {
  fuel_log_id: string
  fuel_log_no: number
  entry_type: FuelEntryType
  meter_delta: number
  tank_delta: number
  company_name: string
  equipment_label: string | null
  hour_meter: number | null
  event_time: string | null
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
