const TZ = 'Asia/Hong_Kong'

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function hkToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function fmtDate(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

export function fmtWeekday(iso: string) {
  return new Intl.DateTimeFormat('zh-HK', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`))
}

export function fmtTime(ts: string | null) {
  if (!ts) return ''
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(
    new Date(ts),
  )
}

export function hkDateOf(ts: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(ts))
}

export function hkNowRounded() {
  const [h, m] = fmtTime(new Date().toISOString()).split(':').map(Number)
  const total = Math.min(Math.round((h * 60 + m) / 5) * 5, 23 * 60 + 55)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function slotKey(slotTime: string) {
  return slotTime.slice(0, 5)
}
