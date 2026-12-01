import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { buildCustomerFridgeExcel } from '@/lib/excel/fridge-sheets'
import { excelResponse } from '@/lib/excel/response'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ yard: string; date: string; customer: string }> },
) {
  const { yard, date, customer: customerId } = await params
  if (!ISO_DATE_RE.test(date) || !UUID_RE.test(customerId)) return new Response('參數錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  if (!yards.some((y) => y.code === yard)) return new Response('冇權限', { status: 403 })

  const rendered = await buildCustomerFridgeExcel(yard, date, customerId)
  if (!rendered) return new Response('當日冇呢個客戶嘅雪櫃記錄（要埋數後先有）', { status: 404 })
  return excelResponse(rendered.xml, rendered.displayName)
}
