import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { serveArchivedOrNull } from '@/lib/pdf/archive'
import { renderTransferSheetPdf } from '@/lib/pdf/render'
import { pdfResponse } from '@/lib/pdf/response'
import { yardHasModule } from '@/lib/yard-modules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request, { params }: { params: Promise<{ yard: string; date: string }> }) {
  const { yard, date } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  const access = yards.find((y) => y.code === yard)
  if (!access) return new Response('冇權限', { status: 403 })
  if (!yardHasModule(access, 'transfer')) return new Response('呢個場未開過貨', { status: 404 })

  const url = new URL(request.url)
  const transferId = url.searchParams.get('id')
  if (transferId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(transferId)) {
    return new Response('過貨表無效', { status: 400 })
  }

  // Day-level archive only when not requesting a single transfer preview.
  if (!transferId) {
    const archived = await serveArchivedOrNull(request, yard, date, 'cargo_transfer')
    if (archived) return archived
  }

  const rendered = await renderTransferSheetPdf(yard, date, transferId ? { transferId } : undefined)
  if (!rendered) {
    return new Response(transferId ? '搵唔到呢份過貨表' : '呢日未有過貨紀錄', { status: 404 })
  }

  const download = url.searchParams.has('download')
  return pdfResponse(rendered.buffer, rendered.displayName, download)
}