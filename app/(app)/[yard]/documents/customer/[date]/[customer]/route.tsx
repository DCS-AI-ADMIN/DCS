import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { rebuildOpenCustomerSheets, resolveCustomerSheetAsOf } from '@/lib/customer-sheet-interim'
import { serveArchivedOrNull } from '@/lib/pdf/archive'
import { renderCustomerSheetPdf } from '@/lib/pdf/render'
import { pdfResponse } from '@/lib/pdf/response'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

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

  const url = new URL(request.url)
  const asOf = await resolveCustomerSheetAsOf(yard, date, url.searchParams.get('asOf'))
  if (asOf) {
    try {
      await rebuildOpenCustomerSheets(yard, date)
    } catch {
      return new Response('未能更新客戶雪櫃表', { status: 500 })
    }
    const rendered = await renderCustomerSheetPdf(yard, date, customerId, { asOf })
    if (!rendered) return new Response('當日冇呢個客戶嘅雪櫃記錄', { status: 404 })
    return pdfResponse(rendered.buffer, rendered.displayName, url.searchParams.has('download'))
  }

  const archived = await serveArchivedOrNull(request, yard, date, 'customer_fridge', customerId)
  if (archived) return archived

  const rendered = await renderCustomerSheetPdf(yard, date, customerId)
  if (!rendered) return new Response('當日冇呢個客戶嘅雪櫃記錄（要埋數後先有）', { status: 404 })

  const download = url.searchParams.has('download')
  return pdfResponse(rendered.buffer, rendered.displayName, download)
}
