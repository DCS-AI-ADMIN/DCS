import 'server-only'
import { renderToBuffer } from '@react-pdf/renderer'
import { loadFridgeSheet } from '@/lib/fridge'
import { loadFuelPage } from '@/lib/fuel'
import { exportFileName } from '@/lib/export-file-name'
import {
  loadCustomerSheet,
  loadYardHeader,
  type CustomerHeader,
  type YardHeader,
} from '@/lib/pdf/data'
import { asOfFileExtra, asOfHint } from '@/lib/customer-sheet-asof'
import { CustomerSheetPdf } from '@/lib/pdf/customer-sheet-pdf'
import { FuelSheetPdf } from '@/lib/pdf/fuel-sheet-pdf'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { InternalSheetPdf } from '@/lib/pdf/internal-sheet-pdf'
import { CustomerTransferPdf, TransferSheetPdf } from '@/lib/pdf/transfer-sheet-pdf'
import { loadTransfersPage } from '@/lib/transfers'
import { groupTransfersByCustomer, type TransferCustomerGroup } from '@/lib/transfer-types'

export { groupTransfersByCustomer }
export type { TransferCustomerGroup }

export async function renderCustomerSheetPdf(
  yard: string,
  date: string,
  customerId: string,
  opts?: { asOf?: string | null },
) {
  const asOf = opts?.asOf ?? null
  const [header, sheet] = await Promise.all([
    loadYardHeader(yard),
    loadCustomerSheet(yard, date, customerId, { asOf }),
  ])
  if (!header || !sheet.customer) return null
  if (sheet.rows.length === 0) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <CustomerSheetPdf
      yard={header}
      date={date}
      customer={sheet.customer}
      columns={sheet.columns}
      rows={sheet.rows}
      asOfHint={asOf ? asOfHint(asOf) : null}
    />,
  )
  const displayName = exportFileName(
    { customer: sheet.customer.name, type: '雪櫃表', yard, date, extra: asOf ? asOfFileExtra(asOf) : null },
    'pdf',
  )
  return { buffer, displayName, yardHeader: header, customer: sheet.customer }
}

export async function renderInternalSheetPdf(yard: string, date: string) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadFridgeSheet(yard, date)])
  if (!header || !data.sheet) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <InternalSheetPdf yard={header} date={date} sheet={data.sheet} slots={data.slots} rows={data.rows} />,
  )
  const displayName = exportFileName({ type: '雪櫃表', yard, date }, 'pdf')
  return { buffer, displayName, yardHeader: header }
}

export async function renderFuelSheetPdf(yard: string, date: string) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadFuelPage(yard, date)])
  if (!header || !data.sheet) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <FuelSheetPdf
      yard={header}
      date={date}
      sheetStatus={data.sheet.status}
      balance={data.balance}
      logs={data.logs}
      operatorName={data.sheet.operator_name}
    />,
  )
  const displayName = exportFileName({ type: '油表', yard, date }, 'pdf')
  return { buffer, displayName, yardHeader: header }
}

export async function renderTransferSheetPdf(
  yard: string,
  date: string,
  opts?: { transferId?: string },
) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadTransfersPage(yard, date)])
  if (!header) return null
  let transfers = data.transfers.filter((t) => t.status !== 'cancelled')
  if (opts?.transferId) {
    transfers = transfers.filter((t) => t.transfer_id === opts.transferId)
  }
  if (transfers.length === 0) return null

  registerPdfFonts()

  // Single-transfer preview (含草稿)：同客戶過貨 PDF 版面
  const single = transfers.length === 1 ? transfers[0] : null
  if (single) {
    const pairs = single.pairs
      .filter((p) => p.laden_container_no || p.empty_container_no)
      .map((p) => ({
        laden: p.laden_container_no ?? '',
        empty: p.empty_container_no ?? '',
      }))
    const isDraft = single.status === 'draft'
    const buffer = await renderToBuffer(
      <CustomerTransferPdf
        yard={header}
        date={date}
        customerName={single.customer_name}
        pairs={pairs}
        draft={isDraft}
      />,
    )
    const displayName = exportFileName(
      {
        customer: single.customer_name,
        type: '過貨資料',
        yard,
        date,
        extra: isDraft ? '草稿' : null,
      },
      'pdf',
    )
    return { buffer, displayName, yardHeader: header }
  }

  const buffer = await renderToBuffer(<TransferSheetPdf yard={header} date={date} transfers={transfers} />)
  const displayName = exportFileName({ type: '過貨表', yard, date }, 'pdf')
  return { buffer, displayName, yardHeader: header }
}

export async function renderCustomerTransferPdf(
  yard: string,
  date: string,
  group: TransferCustomerGroup,
) {
  const header = await loadYardHeader(yard)
  if (!header || group.pairs.length === 0) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <CustomerTransferPdf
      yard={header}
      date={date}
      customerName={group.customerName}
      pairs={group.pairs}
    />,
  )
  const displayName = exportFileName(
    { customer: group.customerName, type: '過貨資料', yard, date },
    'pdf',
  )
  return {
    buffer,
    displayName,
    yardHeader: header,
    customerId: group.customerId,
    customerName: group.customerName,
  }
}

export async function renderAllCustomerTransferPdfs(yard: string, date: string) {
  const data = await loadTransfersPage(yard, date)
  const groups = groupTransfersByCustomer(data.transfers)
  const out: NonNullable<Awaited<ReturnType<typeof renderCustomerTransferPdf>>>[] = []
  for (const group of groups) {
    const resolved =
      group.customerId ||
      data.customers.find((c) => c.name === group.customerName)?.id ||
      null
    const rendered = await renderCustomerTransferPdf(yard, date, {
      ...group,
      customerId: resolved,
    })
    if (rendered) out.push(rendered)
  }
  return out
}

export type RenderedCustomerPdf = {
  buffer: Buffer
  displayName: string
  yardHeader: YardHeader
  customer: CustomerHeader
}
