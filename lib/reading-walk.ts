import type { Reading, ReadingStatus } from '@/lib/fridge-types'

export type ReadingDraft = {
  text: string
  status: ReadingStatus
  setPoint: number | null
  recordedAt: string | null
  save: 'idle' | 'saving' | 'error'
  error?: string
}

export function isReadingDone(reading?: Reading) {
  if (!reading) return false
  if (reading.confirmed) return true
  if (reading.value !== null) return true
  if (reading.status !== 'normal') return true
  return false
}

export type ParsedReading =
  | { ok: true; value: number | null; display: string }
  | { ok: false; error: string }

/** Empty and a lone minus are "no temperature", not an error. */
export function parseReadingInput(text: string): ParsedReading {
  const trimmed = text.trim()
  if (!trimmed || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return { ok: true, value: null, display: '' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value) || value < -40 || value > 40) {
    return { ok: false, error: '溫度要喺 -40 至 40 之間' }
  }
  const rounded = Math.round(value * 10) / 10
  return { ok: true, value: rounded, display: rounded.toFixed(1) }
}

export function readingSaveKey(display: string, status: ReadingStatus) {
  return `${display}|${status}`
}

/** Key for a reading already stored, so an unchanged field is not written again. */
export function initialSaveKey(reading?: Reading) {
  if (!isReadingDone(reading) || !reading) return null
  const display = reading.value == null ? '' : reading.value.toFixed(1)
  return readingSaveKey(display, reading.status)
}

/**
 * Next container that still needs a reading, after `from`, then wrapping
 * to earlier ones. Never returns `from` itself.
 */
export function nextPendingIndex(done: ReadonlySet<string>, ids: readonly string[], from: number) {
  for (let i = from + 1; i < ids.length; i++) if (!done.has(ids[i])) return i
  for (let i = 0; i < from; i++) if (!done.has(ids[i])) return i
  return null
}

export function firstPendingIndex(done: ReadonlySet<string>, ids: readonly string[]) {
  for (let i = 0; i < ids.length; i++) if (!done.has(ids[i])) return i
  return 0
}
