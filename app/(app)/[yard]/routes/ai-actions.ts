'use server'

import { generateText, Output } from 'ai'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'

const MAX_BYTES = 6 * 1024 * 1024
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

const extractionSchema = z.object({
  items: z.array(
    z.object({
      containerNo: z.string().describe('櫃號，4 個英文字母 + 7 個數字，例如 MSKU1234567'),
      bay: z.string().describe('底的代號，同截圖顯示一樣'),
      row: z.number().int().describe('行，由 1 開始'),
      tier: z.number().int().describe('樓，由 1 開始，最底係 1'),
    }),
  ),
})

export type ExtractedSlot = z.infer<typeof extractionSchema>['items'][number]

export async function extractFridgePositions(input: {
  image: string
  bayCodes: string[]
}): Promise<{ items: ExtractedSlot[] } | { error: string }> {
  await requireUser()
  const { image } = input
  if (!DATA_URL_RE.test(image)) return { error: '只支援 PNG、JPG 或 WebP 圖片。' }
  if (image.length * 0.75 > MAX_BYTES) return { error: '圖片太大（上限 6MB）。' }
  const bayCodes = input.bayCodes.filter((c) => /^[\w-]{1,10}$/.test(c)).slice(0, 60)

  try {
    const { output } = await generateText({
      model: 'google/gemini-3.5-flash',
      output: Output.object({ schema: extractionSchema }),
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: [
                '呢張係貨櫃場公司系統嘅截圖，顯示每隻櫃喺邊個底、邊行、邊樓。',
                '只讀取淺藍色格（雪櫃），其他顏色嘅櫃一律忽略。',
                '每隻淺藍色雪櫃，讀出佢嘅櫃號同埋所在嘅底、行、樓。',
                bayCodes.length > 0 ? `呢個場有效嘅底代號：${bayCodes.join('、')}。` : '',
                '睇唔清楚嘅櫃號唔好估，直接略過。',
              ].join('\n'),
            },
            { type: 'file', mediaType: 'image', data: image },
          ],
        },
      ],
    })
    return { items: output.items }
  } catch (error) {
    console.error('[routes] AI extraction failed', error)
    return { error: 'AI 辨識失敗，請再試或者換張清楚啲嘅截圖。' }
  }
}
