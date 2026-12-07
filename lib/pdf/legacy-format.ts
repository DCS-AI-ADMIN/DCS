import { fmtTime } from '@/lib/dates'

/** Shared formatting helpers to match legacy Excel/PDF samples. */

/** DD/MM/YYYY like 30/11/2026 */
export function fmtDdMmYyyy(iso: string) {
  const [y, m, d] = iso.split('-')
  if (!y || !m || !d) return iso
  return `${d}/${m}/${y}`
}

/** M月D日 like 11月12日 / 9月11日 */
export function fmtMonthDayZh(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${m}月${d}日`
}

/** MM月DD日, zero-padded. */
export function fmtMonthDayPadded(iso: string | null | undefined) {
  if (!iso) return ''
  const [, m, d] = iso.split('-')
  if (!m || !d) return ''
  return `${m.padStart(2, '0')}月${d.padStart(2, '0')}日`
}

/** 雪櫃表／客戶雪櫃表入場欄：12月07日 14:30；過貨則 12月07日 過貨。空格用不斷行，避免拉高行。 */
export function fmtPdfEntry(isoDate: string | null | undefined, at: string | null | undefined, label: string | null | undefined) {
  const day = fmtMonthDayPadded(isoDate)
  const gap = '\u00a0'
  if (label === '過貨') return day ? `${day}${gap}過貨` : '過貨'
  const time = at ? fmtTime(at) : ''
  if (day && time) return `${day}${gap}${time}`
  return day || time
}

/** Oldest entry first. Rows without a timestamp go last, then by container number. */
export function comparePdfEntry(
  aAt: string | null | undefined,
  bAt: string | null | undefined,
  aNo: string,
  bNo: string,
) {
  if (aAt && bAt && aAt !== bAt) return aAt < bAt ? -1 : 1
  if (aAt && !bAt) return -1
  if (!aAt && bAt) return 1
  return aNo.localeCompare(bNo)
}

/** Plain integer without thousand separators (legacy oil PDFs). */
export function plainInt(value: number | null | undefined, empty = '') {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return empty
  return String(Math.round(Number(value)))
}

/** HH:MM without leading zero on hour when possible — sample uses 7:40 */
export function fmtTimeLoose(time: string | null | undefined) {
  if (!time) return ''
  const raw = time.slice(0, 5)
  const [h, m] = raw.split(':')
  if (!h || !m) return raw
  return `${Number(h)}:${m}`
}
