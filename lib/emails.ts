import { normalizeEmail } from '@/lib/username'

const EMAIL_SPLIT = /[\s,;，；]+/

/** Split a yard or customer address field into unique, lowercase emails. */
export function parseEmailList(raw: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of String(raw ?? '').split(EMAIL_SPLIT)) {
    const email = normalizeEmail(part)
    if (!email || seen.has(email)) continue
    seen.add(email)
    out.push(email)
  }
  return out
}

/** First address in a list. */
export function primaryEmail(raw: string | null | undefined): string {
  return parseEmailList(raw)[0] ?? ''
}

/** 場地電郵存在 yards.custom_fields.contact_email。未填時用內部寄件電郵嘅第一個，避免舊文件冇電郵。 */
export function storedContactEmail(fields: unknown): string {
  if (!fields || typeof fields !== 'object') return ''
  const value = (fields as { contact_email?: unknown }).contact_email
  return typeof value === 'string' ? normalizeEmail(value) : ''
}

export function yardContactEmail(fields: unknown, internalList: string | null | undefined): string {
  return storedContactEmail(fields) || primaryEmail(internalList)
}
