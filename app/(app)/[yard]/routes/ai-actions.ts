'use server'

import { generateText, NoObjectGeneratedError, Output } from 'ai'
import { z } from 'zod'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { persistOcrUpload } from '@/lib/routes/ocr'
import { createClient } from '@/lib/supabase/server'

const MAX_BYTES = 6 * 1024 * 1024
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/
const MODELS = ['google/gemini-3.5-flash', 'google/gemini-3-flash'] as const
const CONTAINER_RE = /^[A-Z]{4}\d{7}$/

// Numbers stay loose here because the model sometimes returns "3" or 3.0; they are normalised below.
const looseNumber = z.union([z.number(), z.string()])

const extractionSchema = z.object({
  items: z.array(
    z.object({
      containerNo: z.string().describe('櫃號，4 個英文字母 + 7 個數字，例如 MSKU1234567'),
      bay: z.string().describe('底的代號，同截圖顯示一樣'),
      row: looseNumber.describe('行，由 1 開始'),
      tier: looseNumber.describe('樓，由 1 開始，最底係 1'),
    }),
  ),
})

export type ExtractedSlot = { containerNo: string; bay: string; row: number; tier: number }

function toInt(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : null
}

function normaliseItems(raw: unknown): ExtractedSlot[] {
  const list = Array.isArray(raw) ? raw : (raw as { items?: unknown })?.items
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: ExtractedSlot[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const containerNo = String(r.containerNo ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const bay = String(r.bay ?? '').trim().toUpperCase()
    const row = toInt(r.row)
    const tier = toInt(r.tier)
    if (!CONTAINER_RE.test(containerNo) || !bay || row === null || tier === null) continue
    if (seen.has(containerNo)) continue
    seen.add(containerNo)
    out.push({ containerNo, bay, row, tier })
  }
  return out
}

function salvageJson(text: string | undefined): ExtractedSlot[] {
  if (!text) return []
  const start = text.search(/[[{]/)
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'))
  if (start < 0 || end <= start) return []
  try {
    return normaliseItems(JSON.parse(text.slice(start, end + 1)))
  } catch {
    return []
  }
}

export async function extractFridgePositions(input: {
  image: string
  bayCodes: string[]
}): Promise<{ items: ExtractedSlot[] } | { error: string }> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限使用 AI 辨識。' }
  const { image } = input
  if (!DATA_URL_RE.test(image)) return { error: '只支援 PNG、JPG 或 WebP 圖片。' }
  if (image.length * 0.75 > MAX_BYTES) return { error: '圖片太大（上限 6MB）。' }
  const bayCodes = input.bayCodes.filter((c) => /^[\w-]{1,10}$/.test(c)).slice(0, 60)

  const prompt = [
    '呢張係貨櫃場公司系統嘅截圖，顯示每隻櫃喺邊個底、邊行、邊樓。',
    '只讀取淺藍色格（雪櫃），其他顏色嘅櫃一律忽略。',
    '每隻淺藍色雪櫃，讀出佢嘅櫃號同埋所在嘅底、行、樓（行同樓用阿拉伯數字）。',
    bayCodes.length > 0 ? `呢個場有效嘅底代號：${bayCodes.join('、')}。` : '',
    '睇唔清楚嘅櫃號唔好估，直接略過。搵唔到任何雪櫃就回傳空嘅 items。',
  ]
    .filter(Boolean)
    .join('\n')

  let lastError: unknown
  for (const model of MODELS) {
    try {
      const { output } = await generateText({
        model,
        maxRetries: 2,
        abortSignal: AbortSignal.timeout(90_000),
        output: Output.object({ schema: extractionSchema }),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'file', mediaType: 'image/jpeg', data: image },
            ],
          },
        ],
      })
      return { items: normaliseItems(output) }
    } catch (error) {
      lastError = error
      if (NoObjectGeneratedError.isInstance(error)) {
        const salvaged = salvageJson(error.text)
        if (salvaged.length > 0) return { items: salvaged }
      }
      console.error(`[routes] AI extraction failed with ${model}`, error instanceof Error ? error.message : error)
    }
  }

  const message = lastError instanceof Error ? lastError.message : ''
  if (/timeout|aborted/i.test(message)) return { error: 'AI 辨識超時，請再試一次。' }
  return { error: 'AI 辨識失敗，請再試或者換張清楚啲嘅截圖。' }
}

/** Persist screenshot + candidates for audit; returns ocr_uploads.id. */
export async function recordOcrUpload(input: {
  yard: string
  date: string
  image: string
  candidates: ExtractedSlot[]
  applied: boolean
}): Promise<{ id: string } | { error: string }> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限儲存 OCR 紀錄。' }
  if (!ISO_DATE_RE.test(input.date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { data: allowed } = await supabase.rpc('can_write_yard', { p_yard: input.yard })
  if (!allowed) return { error: '你冇權限喺呢個場操作。' }
  try {
    const id = await persistOcrUpload({
      yard: input.yard,
      date: input.date,
      image: input.image,
      candidates: input.candidates,
      userId: session.user.id,
      status: input.applied ? 'applied' : 'reviewed',
    })
    return { id }
  } catch (err) {
    console.error('[routes] ocr persist failed', err instanceof Error ? err.message : err)
    return { error: err instanceof Error ? err.message : '儲存 OCR 截圖失敗。' }
  }
}
