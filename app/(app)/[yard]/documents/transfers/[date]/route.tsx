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

  const archived = await serveArchivedOrNull(request, yard, date, 'cargo_transfer')
  if (archived) return archived

  const rendered = await renderTransferSheetPdf(yard, date)
  if (!rendered) return new Response('呢日未有過貨紀錄', { status: 404 })

  const download = new URL(request.url).searchParams.has('download')
  return pdfResponse(rendered.buffer, rendered.displayName, download)
}