import 'server-only'
import { renderToBuffer } from '@react-pdf/renderer'
import { loadFridgeSheet } from '@/lib/fridge'
import {
  loadCustomerSheet,
  loadYardHeader,
  pdfFileName,
  type CustomerHeader,
  type YardHeader,
} from '@/lib/pdf/data'
import { CustomerSheetPdf } from '@/lib/pdf/customer-sheet-pdf'
import { registerPdfFonts } from '@/lib/pdf/fonts'
import { InternalSheetPdf } from '@/lib/pdf/internal-sheet-pdf'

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
  const displayName = `${pdfFileName([yard, date, '內部雪櫃表'])}.pdf`
  return { buffer, displayName, yardHeader: header }
}

export type RenderedCustomerPdf = {
  buffer: Buffer
  displayName: string
  yardHeader: YardHeader
  customer: CustomerHeader
}
