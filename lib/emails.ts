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

/** First address. PDF 抬頭同 Reply-To 用呢個，避免多個內部收件人整欄顯示。 */
export function primaryEmail(raw: string | null | undefined): string {
  return parseEmailList(raw)[0] ?? ''
}
