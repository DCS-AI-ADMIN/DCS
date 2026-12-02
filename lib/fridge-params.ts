import { slotKey } from '@/lib/dates'

/** URL segment for readings routes, e.g. 10:30 → 1030. Safe for client components. */
export function slotToParam(slotTime: string) {
  return slotKey(slotTime).replace(':', '')
}

export function paramToSlot(param: string) {
  return /^\d{4}$/.test(param) ? `${param.slice(0, 2)}:${param.slice(2)}` : null
}
