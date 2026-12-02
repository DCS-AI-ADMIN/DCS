import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { serveArchivedOrNull } from '@/lib/pdf/archive'
import { renderCustomerTransferPdf } from '@/lib/pdf/render'
import { pdfResponse } from '@/lib/pdf/response'
import { loadTransfersPage } from '@/lib/transfers'
import { groupTransfersByCustomer } from '@/lib/transfer-types'
import { yardHasModule } from '@/lib/yard-modules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const UUID_RE = /^[0-9a-f-]{36}$/i

export async function GET(
  request: Request,
  { params }: { params: Promise<{ yard: string; date: string; customer: string }> },
) {
  const { yard, date, customer } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  const access = yards.find((y) => y.code === yard)
  if (!access) return new Response('冇權限', { status: 403 })
  if (!yardHasModule(access, 'transfer')) return new Response('呢個場未開過貨', { status: 404 })

  const customerId = UUID_RE.test(customer) ? customer : null
  const customerName = customerId ? null : decodeURIComponent(customer)

  if (customerId) {
    const archived = await serveArchivedOrNull(request, yard, date, 'cargo_transfer', customerId)
    if (archived) return archived
  }

  const data = await loadTransfersPage(yard, date)
  const groups = groupTransfersByCustomer(data.transfers)
  const group = customerId
    ? groups.find((g) => g.customerId === customerId)
    : groups.find((g) => g.customerName === customerName)
  if (!group) return new Response('搵唔到呢個客戶嘅過貨資料', { status: 404 })

  const rendered = await renderCustomerTransferPdf(yard, date, group)
  if (!rendered) return new Response('呢日未有過貨紀錄', { status: 404 })

  const download = new URL(request.url).searchParams.has('download')
  return pdfResponse(rendered.buffer, rendered.displayName, download)
}
