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
import { TransferSheetPdf } from '@/lib/pdf/transfer-sheet-pdf'
import { loadTransfersPage } from '@/lib/transfers'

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
  const displayName = `${pdfFileName([sheet.customer.short_code || sheet.customer.name, yard, date])}.pdf`
  return { buffer, displayName, yardHeader: header, customer: sheet.customer }
}

export async function renderInternalSheetPdf(yard: string, date: string) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadFridgeSheet(yard, date)])
  if (!header || !data.sheet) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(
    <InternalSheetPdf yard={header} date={date} sheet={data.sheet} slots={data.slots} rows={data.rows} />,
  )
  const displayName = `${pdfFileName([yard, date, '雪櫃表'])}.pdf`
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
  const displayName = `${pdfFileName([yard, date, '油表'])}.pdf`
  return { buffer, displayName, yardHeader: header }
}

export async function renderTransferSheetPdf(yard: string, date: string) {
  const [header, data] = await Promise.all([loadYardHeader(yard), loadTransfersPage(yard, date)])
  if (!header) return null
  const transfers = data.transfers.filter((t) => t.status !== 'cancelled')
  if (transfers.length === 0) return null

  registerPdfFonts()
  const buffer = await renderToBuffer(<TransferSheetPdf yard={header} date={date} transfers={transfers} />)
  const displayName = `${pdfFileName([yard, date, '過貨表'])}.pdf`
  return { buffer, displayName, yardHeader: header }
}

export type RenderedCustomerPdf = {
  buffer: Buffer
  displayName: string
  yardHeader: YardHeader
  customer: CustomerHeader
}
