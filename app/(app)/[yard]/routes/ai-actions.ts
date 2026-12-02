'use server'

import { generateText, NoObjectGeneratedError, Output } from 'ai'
import { z } from 'zod'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { persistOcrUpload } from '@/lib/routes/ocr'
import { createClient } from '@/lib/supabase/server'

const MAX_BYTES = 6 * 1024 * 1024
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/
/** Flash models via Gateway; Vertex-hosted ones need providerOptions.vertex. */
const MODELS = ['google/gemini-3-flash', 'google/gemini-3.5-flash', 'google/gemini-2.5-flash'] as const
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
    const containerNo = String(r.containerNo ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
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

/** Strip thinking / prose so leftover JSON can still be parsed. */
function stripThinking(text: string) {
  return text
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\/?think>[\s\S]*?<\/think>/gi, '')
    .trim()
}

/** null = could not parse JSON; array (maybe empty) = parsed OK. */
function salvageJson(text: string | undefined): ExtractedSlot[] | null {
  if (!text) return null
  const cleaned = stripThinking(text)
  const start = cleaned.search(/[[{]/)
  const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'))
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1))
    if (Array.isArray(parsed)) return normaliseItems(parsed)
    if (parsed && typeof parsed === 'object' && 'items' in parsed) return normaliseItems(parsed)
    return null
  } catch {
    return null
  }
}

function parseDataUrl(image: string) {
  const match = DATA_URL_RE.exec(image)
  if (!match) return null
  return { mediaType: `image/${match[1]}` as const, base64: match[2] }
}

/** Apply thinking disable for both Google AI and Vertex (Gateway may route either). */
function thinkingProviderOptions(model: (typeof MODELS)[number]) {
  const thinkingConfig = model.includes('2.5')
    ? { thinkingBudget: 0, includeThoughts: false }
    : { thinkingLevel: 'minimal' as const, includeThoughts: false }
  return {
    google: { thinkingConfig, structuredOutputs: true },
    vertex: { thinkingConfig, structuredOutputs: true },
  }
}

function buildPrompt(bayCodes: string[]) {
  return [
    '呢張係貨櫃場公司系統嘅截圖，顯示每隻櫃喺邊個底、邊行、邊樓。',
    '只讀取淺藍色格（雪櫃），其他顏色嘅櫃一律忽略。',
    '每隻淺藍色雪櫃，讀出佢嘅櫃號同埋所在嘅底、行、樓（行同樓用阿拉伯數字）。',
    bayCodes.length > 0 ? `呢個場有效嘅底代號：${bayCodes.join('、')}。` : '',
    '睇唔清楚嘅櫃號唔好估，直接略過。搵唔到任何雪櫃就回傳空嘅 items。',
    '只回傳 JSON，格式：{"items":[{"containerNo":"MSKU1234567","bay":"A1","row":1,"tier":1}]}，唔好加解釋。',
  ]
    .filter(Boolean)
    .join('\n')
}

function imageMessage(prompt: string, mediaType: string, base64: string) {
  return {
    role: 'user' as const,
    content: [
      { type: 'text' as const, text: prompt },
      // Prefer image part with bytes; Gateway/Gemini accept this reliably.
      { type: 'image' as const, image: Buffer.from(base64, 'base64'), mediaType },
    ],
  }
}

function shortError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return message.replace(/\s+/g, ' ').slice(0, 120)
}

async function extractWithModel(
  model: (typeof MODELS)[number],
  prompt: string,
  mediaType: string,
  base64: string,
): Promise<ExtractedSlot[]> {
  const providerOptions = thinkingProviderOptions(model)
  const messages = [imageMessage(prompt, mediaType, base64)]

  try {
    const { output } = await generateText({
      model,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(90_000),
      // Top-level reasoning maps across Gateway providers; 'none' when supported.
      reasoning: 'none',
      output: Output.object({ schema: extractionSchema }),
      providerOptions,
      messages,
    })
    return normaliseItems(output)
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) {
      const salvaged = salvageJson(error.text)
      if (salvaged !== null) return salvaged
    }

    // Fallback: plain text JSON (no Output.object) — avoids thinking/schema parse traps.
    const { text } = await generateText({
      model,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(90_000),
      reasoning: 'none',
      providerOptions,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `${prompt}\n\nIMPORTANT: Reply with ONLY a JSON object. No markdown fences.`,
            },
            { type: 'image', image: Buffer.from(base64, 'base64'), mediaType },
          ],
        },
      ],
    })
    const fromText = salvageJson(text)
    if (fromText !== null) return fromText
    throw error
  }
}

export async function extractFridgePositions(input: {
  image: string
  bayCodes: string[]
}): Promise<{ items: ExtractedSlot[] } | { error: string }> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限使用 AI 辨識。' }
  const payload = parseDataUrl(input.image)
  if (!payload) return { error: '只支援 PNG、JPG 或 WebP 圖片。' }
  if (input.image.length * 0.75 > MAX_BYTES) return { error: '圖片太大（上限 6MB）。' }
  const bayCodes = input.bayCodes.filter((c) => /^[\w-]{1,10}$/.test(c)).slice(0, 60)
  const prompt = buildPrompt(bayCodes)

  let lastError: unknown
  for (const model of MODELS) {
    try {
      const items = await extractWithModel(model, prompt, payload.mediaType, payload.base64)
      return { items }
    } catch (error) {
      lastError = error
      console.error(
        `[routes] AI extraction failed with ${model}`,
        error instanceof Error ? error.message : error,
      )
    }
  }

  const message = lastError instanceof Error ? lastError.message : ''
  if (/timeout|aborted/i.test(message)) return { error: 'AI 辨識超時，請再試一次。' }
  if (/api key|unauthorized|401|403/i.test(message)) return { error: 'AI 服務未設定或無權限，請聯絡管理員。' }
  if (/credit card|ai gateway credit|billing|payment/i.test(message)) {
    return {
      error:
        'AI Gateway 未能扣款／未開通：請喺 Vercel → AI Gateway 加信用卡以使用免費額度，然後再試。',
    }
  }
  const detail = shortError(lastError)
  return {
    error: detail
      ? `AI 辨識失敗（${detail}）。請再試或者換張清楚啲嘅截圖。`
      : 'AI 辨識失敗，請再試或者換張清楚啲嘅截圖。',
  }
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
