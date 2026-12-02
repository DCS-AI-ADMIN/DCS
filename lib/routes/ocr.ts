import 'server-only'
import { randomUUID } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

export type OcrCandidate = { containerNo: string; bay: string; row: number; tier: number }

const BUCKET = 'ocr-images'
const DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/

function parseDataUrl(image: string) {
  const match = DATA_URL_RE.exec(image)
  if (!match) return null
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1]
  const mime = `image/${match[1]}`
  return { ext, mime, buffer: Buffer.from(match[2], 'base64') }
}

/** Upload screenshot + insert ocr_uploads row. Best-effort callers should tolerate null. */
export async function persistOcrUpload(args: {
  yard: string
  date: string
  image: string
  candidates: OcrCandidate[]
  userId: string
  status?: 'pending' | 'reviewed' | 'applied'
}) {
  const parsed = parseDataUrl(args.image)
  if (!parsed) throw new Error('只支援 PNG、JPG 或 WebP 圖片。')

  const supabase = await createClient()
  const { data: mapId, error: mapError } = await supabase.rpc('ensure_route_map', {
    p_yard: args.yard,
    p_date: args.date,
  })
  if (mapError || !mapId) throw mapError ?? new Error('建立路線圖失敗')

  const id = randomUUID()
  const objectKey = `${args.yard}/${args.date}/${id}.${parsed.ext}`
  const storagePath = `${BUCKET}/${objectKey}`

  const admin = createAdminClient()
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(objectKey, parsed.buffer, {
    contentType: parsed.mime,
    upsert: false,
  })
  if (uploadError) throw uploadError

  const { data, error } = await supabase
    .from('ocr_uploads')
    .insert({
      id,
      route_map_id: mapId,
      storage_path: storagePath,
      engine: 'vision',
      raw_text: null,
      candidates: args.candidates,
      status: args.status ?? 'applied',
      created_by: args.userId,
    })
    .select('id')
    .single<{ id: string }>()

  if (error) {
    await admin.storage.from(BUCKET).remove([objectKey]).catch(() => undefined)
    throw error
  }
  return data.id
}
