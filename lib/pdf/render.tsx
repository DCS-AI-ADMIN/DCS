import 'server-only'
import { renderToBuffer } from '@react-pdf/renderer'
import { loadFridgeSheet } from '@/lib/fridge'
import { loadFuelPage } from '@/lib/fuel'
import {
  loadCustomerSheet,
  loadYardHeader,
  pdfFileName,
  type CustomerHeader,
  type YardHeader,
} from '@/lib/pdf/data'
import { CustomerSheetPdf } from '@/lib/pdf/customer-sheet-pdf'
import { FuelSheetPdf } from '@/lib/pdf/fuel-sheet-pdf'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { InternalSheetPdf } from '@/lib/pdf/internal-sheet-pdf'
import { CustomerTransferPdf, TransferSheetPdf } from '@/lib/pdf/transfer-sheet-pdf'
import { loadTransfersPage } from '@/lib/transfers'
import { groupTransfersByCustomer, type TransferCustomerGroup } from '@/lib/transfer-types'

export { groupTransfersByCustomer }
export type { TransferCustomerGroup }

export async function renderCustomerSheetPdf(yard: string, date: string, customerId: string) {
  const [header, sheet] = await Promise.all([loadYardHeader(yard), loadCustomerSheet(yard, date, customerId)])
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
    />,
  )
  const displayName = `${pdfFileName([sheet.customer.name, yard, date])}.pdf`
  return { buffer, displayName, yardHeader: header, customer: sheet.customer }
}

export async function renderInternalSheetPdf(yard: string, date: string) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadFridgeSheet(yard, date)])
  if (!header || !data.sheet) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <InternalSheetPdf yard={header} date={date} sheet={data.sheet} slots={data.slots} rows={data.rows} />,
  )
  // 匯出／下載檔名：雪櫃表_場地_年月日（例如 雪櫃表_K_20260301.pdf）
  const ymd = date.replace(/-/g, '')
  const displayName = `${pdfFileName(['雪櫃表', yard, ymd])}.pdf`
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
  // Match legacy sample: 油表 DD-MM-YYYY.pdf
  const [y, m, d] = date.split('-')
  const displayName = y && m && d ? `油表 ${d}-${m}-${y}.pdf` : `${pdfFileName([yard, date, '油表'])}.pdf`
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
  const buffer = await renderToBuffer(<TransferSheetPdf yard={header} date={date} transfers={transfers} />)
  const single = transfers.length === 1 ? transfers[0] : null
  const displayName = single
    ? `${pdfFileName([yard, date, `過貨#${single.transfer_no}`, single.customer_name])}.pdf`
    : `${pdfFileName([yard, date, '過貨表'])}.pdf`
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
  const displayName = `${group.customerName}過貨資料 ${date} ${yard}.pdf`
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
