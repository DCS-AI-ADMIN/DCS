import { renderToBuffer } from '@react-pdf/renderer'
import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { loadFridgeSheet } from '@/lib/fridge'
import { loadYardHeader, pdfFileName } from '@/lib/pdf/data'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { InternalSheetPdf } from '@/lib/pdf/internal-sheet-pdf'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request, { params }: { params: Promise<{ yard: string; date: string }> }) {
  const { yard, date } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  if (!yards.some((y) => y.code === yard)) return new Response('冇權限', { status: 403 })

  const [header, data] = await Promise.all([loadYardHeader(yard), loadFridgeSheet(yard, date)])
  if (!header || !data.sheet) return new Response('搵唔到當日雪櫃表', { status: 404 })

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <InternalSheetPdf yard={header} date={date} sheet={data.sheet} slots={data.slots} rows={data.rows} />,
  )

  const name = `${pdfFileName([yard, date, '內部雪櫃表'])}.pdf`
  const download = new URL(request.url).searchParams.has('download')
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
