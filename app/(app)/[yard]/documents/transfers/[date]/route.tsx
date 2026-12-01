import { renderToBuffer } from '@react-pdf/renderer'
import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { loadYardHeader, pdfFileName } from '@/lib/pdf/data'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { pdfResponse } from '@/lib/pdf/response'
import { TransferSheetPdf } from '@/lib/pdf/transfer-sheet-pdf'
import { loadTransfersPage } from '@/lib/transfers'
import { yardHasModule } from '@/lib/yard-modules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ yard: string; date: string }> }) {
  const { yard, date } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  const access = yards.find((y) => y.code === yard)
  if (!access) return new Response('冇權限', { status: 403 })
  if (!yardHasModule(access, 'transfer')) return new Response('呢個場未開過貨', { status: 404 })

  const [header, data] = await Promise.all([loadYardHeader(yard), loadTransfersPage(yard, date)])
  if (!header) return new Response('搵唔到場地', { status: 404 })

  const transfers = data.transfers.filter((t) => t.status !== 'cancelled')
  if (transfers.length === 0) return new Response('呢日未有過貨紀錄', { status: 404 })

  registerPdfFonts()
  const buffer = await renderToBuffer(<TransferSheetPdf yard={header} date={date} transfers={transfers} />)

  const download = new URL(request.url).searchParams.has('download')
  return pdfResponse(buffer, pdfFileName([yard, date, '過貨表']), download)
}
