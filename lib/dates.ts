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

/** Closed days staff may reopen: today and the previous 7 calendar days (HK). */
export function canReopenDate(iso: string) {
  return iso >= addDays(hkToday(), -7)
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

export function hkClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '00'
  const hour = pick('hour') === '24' ? '00' : pick('hour')
  return {
    date: `${pick('year')}-${pick('month')}-${pick('day')}`,
    hour: Number(hour),
    minute: Number(pick('minute')),
    second: Number(pick('second')),
  }
}

/** 23:51–23:59 HK: show the 10-minute auto-close countdown. */
export function isAutoCloseCountdownWindow(now = new Date()) {
  const clock = hkClock(now)
  return clock.hour === 23 && clock.minute >= 51
}

export function secondsUntilHkMidnight(now = new Date()) {
  const clock = hkClock(now)
  return Math.max(0, (23 - clock.hour) * 3600 + (59 - clock.minute) * 60 + (60 - clock.second))
}

/** After midnight, skip auto-close only when staff cancelled during last night's countdown. */
export function autoCloseWasCancelled(cancelledOn: string | null | undefined, today = hkToday()) {
  return Boolean(cancelledOn && cancelledOn === addDays(today, -1))
}

/** Round HH:MM to nearest 5 minutes (四捨五入；最高 23:55). */
export function roundHHmmTo5(hhmm: string) {
  const [hRaw, mRaw] = hhmm.trim().slice(0, 5).split(':')
  const h = Number(hRaw)
  const m = Number(mRaw)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm.trim().slice(0, 5)
  const total = Math.min(Math.round((h * 60 + m) / 5) * 5, 23 * 60 + 55)
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function hkNowRounded() {
  return roundHHmmTo5(fmtTime(new Date().toISOString()))
}

export function slotKey(slotTime: string) {
  return slotTime.slice(0, 5)
}
