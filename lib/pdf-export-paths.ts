/** Per-venue local folder hints for PDF export / filing (browser cannot write server-side). */

export const PDF_EXPORT_PATH_KINDS = [
  'internal_fridge',
  'customer_fridge',
  'fuel',
  'transfer',
] as const

export type PdfExportPathKind = (typeof PDF_EXPORT_PATH_KINDS)[number]

export const PDF_EXPORT_PATH_LABELS: Record<PdfExportPathKind, string> = {
  internal_fridge: '雪櫃表 PDF',
  customer_fridge: '客戶雪櫃表 PDF',
  fuel: '油表 PDF',
  transfer: '過貨表 PDF',
}

export function pdfExportPathKey(kind: PdfExportPathKind) {
  return `pdf.export_root.${kind}` as const
}

export type YardPdfExportPaths = Record<PdfExportPathKind, string>

export function emptyYardPdfExportPaths(): YardPdfExportPaths {
  return {
    internal_fridge: '',
    customer_fridge: '',
    fuel: '',
    transfer: '',
  }
}

export function transferExportRootStorageKey(yard: string) {
  return `dcs.pdf.export_root.transfer.${yard}`
}
