const MINUS_VARIANTS = /[\u2212\u2010-\u2015\uFE63\uFF0D]/g
const FULLWIDTH_DIGITS = /[\uFF10-\uFF19]/g

// Chinese/Japanese keyboards emit full-width or typographic minus signs; normalise them so the sign survives.
export function sanitizeTemp(raw: string) {
  const ascii = raw
    .replace(MINUS_VARIANTS, '-')
    .replace(FULLWIDTH_DIGITS, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0))
    .replace(/[\uFF0E\u3002]/g, '.')
    .replace(/[^\d.\-]/g, '')
  const negative = ascii.startsWith('-')
  const body = ascii.replace(/-/g, '')
  return negative ? `-${body}` : body
}

export function toggleMinus(text: string) {
  return text.startsWith('-') ? text.slice(1) : `-${text}`
}

export function parseTemp(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed || trimmed === '-') return null
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : null
}
