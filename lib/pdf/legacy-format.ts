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
