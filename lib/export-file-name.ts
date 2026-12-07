/** Download name: optional customer, document type, yard, YYYY-MM-DD. Example: 亞洲 雪櫃表 K 2026-12-03 */
export function exportFileStem(parts: {
  customer?: string | null
  type: string
  yard: string
  date: string
  extra?: string | null
}) {
  return [parts.customer, parts.type, parts.yard, parts.date, parts.extra]
    .map((part) => (part ?? '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
}

export function exportFileName(
  parts: {
    customer?: string | null
    type: string
    yard: string
    date: string
    extra?: string | null
  },
  ext: string,
) {
  const suffix = ext.startsWith('.') ? ext : `.${ext}`
  return `${exportFileStem(parts)}${suffix}`
}
