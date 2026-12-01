import { renderToBuffer } from '@react-pdf/renderer'
import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { loadFuelPage } from '@/lib/fuel'
import { loadYardHeader, pdfFileName } from '@/lib/pdf/data'
import { FuelSheetPdf } from '@/lib/pdf/fuel-sheet-pdf'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { pdfResponse } from '@/lib/pdf/response'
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
  if (!yardHasModule(access, 'fuel')) return new Response('呢個場未開油表', { status: 404 })

  const [header, data] = await Promise.all([loadYardHeader(yard), loadFuelPage(yard, date)])
  if (!header || !data.sheet) return new Response('搵唔到當日雪櫃表／開日紀錄', { status: 404 })

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <FuelSheetPdf
      yard={header}
      date={date}
      sheetStatus={data.sheet.status}
      balance={data.balance}
      logs={data.logs}
    />,
  )

  const download = new URL(request.url).searchParams.has('download')
  return pdfResponse(buffer, pdfFileName([yard, date, '油表']), download)
}
