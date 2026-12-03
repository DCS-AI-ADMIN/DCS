export const USERNAME_RE = /^[a-z0-9._-]{1,32}$/

export const USERNAME_HINT = '用戶名稱要 1–32 個字元，只可以用英文細楷、數字同 . _ - 符號。'

export function normalizeUsername(raw: FormDataEntryValue | null) {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(/\s/g, '')
    .toLowerCase()
}

export function normalizeEmail(raw: FormDataEntryValue | null) {
  return String(raw ?? '')
    .normalize('NFKC')
    .replace(/\s/g, '')
    .toLowerCase()
}

export const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/

/** Supabase Auth requires an email, so accounts without one get an internal placeholder that never receives mail. */
export function placeholderEmail(username: string) {
  return `${username}@users.dcs.local`
}

export function isPlaceholderEmail(email: string | null | undefined) {
  return !!email && email.endsWith('@users.dcs.local')
}
