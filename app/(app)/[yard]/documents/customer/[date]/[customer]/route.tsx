import { renderToBuffer } from '@react-pdf/renderer'
import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { loadCustomerSheet, loadYardHeader, pdfFileName } from '@/lib/pdf/data'
import { CustomerSheetPdf } from '@/lib/pdf/customer-sheet-pdf'
import { registerPdfFonts } from '@/lib/pdf/fonts'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  request: Request,
  { params }: { params: Promise<{ yard: string; date: string; customer: string }> },
) {
  const { yard, date, customer: customerId } = await params
  if (!ISO_DATE_RE.test(date) || !UUID_RE.test(customerId)) return new Response('參數錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  if (!yards.some((y) => y.code === yard)) return new Response('冇權限', { status: 403 })

  const [header, sheet] = await Promise.all([loadYardHeader(yard), loadCustomerSheet(yard, date, customerId)])
  if (!header || !sheet.customer) return new Response('搵唔到客戶', { status: 404 })
  if (sheet.rows.length === 0) return new Response('當日冇呢個客戶嘅雪櫃記錄（要埋數後先有）', { status: 404 })

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <CustomerSheetPdf yard={header} date={date} customer={sheet.customer} columns={sheet.columns} rows={sheet.rows} />,
  )

  const name = `${pdfFileName([sheet.customer.short_code || sheet.customer.name, yard, date])}.pdf`
  const download = new URL(request.url).searchParams.has('download')
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
