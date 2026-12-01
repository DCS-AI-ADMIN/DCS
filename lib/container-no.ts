/** ISO 6346 letter values (multiples of 11 skipped). Matches public.is_valid_container_no. */
const LETTER_VALUES: Record<string, number> = {
  A: 10,
  B: 12,
  C: 13,
  D: 14,
  E: 15,
  F: 16,
  G: 17,
  H: 18,
  I: 19,
  J: 20,
  K: 21,
  L: 23,
  M: 24,
  N: 25,
  O: 26,
  P: 27,
  Q: 28,
  R: 29,
  S: 30,
  T: 31,
  U: 32,
  V: 34,
  W: 35,
  X: 36,
  Y: 37,
  Z: 38,
}

const FULLWIDTH_ALNUM = /[\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g

/** Strip spaces, fullwidth→halfwidth, uppercase — same intent as DB upper(regexp_replace(..., '\s', '', 'g')). */
export function normalizeContainerNo(raw: string) {
  return raw
    .replace(FULLWIDTH_ALNUM, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toUpperCase()
    .replace(/\s/g, '')
}

function checkDigitOk(body11: string) {
  let sum = 0
  for (let i = 0; i < 10; i++) {
    const c = body11[i]!
    const v = i < 4 ? LETTER_VALUES[c] : Number(c)
    if (v === undefined || Number.isNaN(v)) return false
    sum += v * (1 << i)
  }
  return (sum % 11) % 10 === Number(body11[10])
}

/** Aligns with public.is_valid_container_no: *private (2–20) or ISO 6346 with check digit. */
export function isValidContainerNo(raw: string) {
  const p = normalizeContainerNo(raw)
  if (!p) return false
  if (p.startsWith('*')) return p.length >= 2 && p.length <= 20
  if (!/^[A-Z]{4}[0-9]{7}$/.test(p)) return false
  return checkDigitOk(p)
}

export const CONTAINER_NO_HINT =
  '櫃號要係 4 個英文字母加 7 個數字（含校驗碼），例如 SEKU9133651；私家櫃用 * 開頭。'
