/** Per-venue local folder hints for PDF export / filing (browser cannot write server-side). */

export const PDF_EXPORT_PATH_KINDS = ['sheets', 'transfer'] as const

export type PdfExportPathKind = (typeof PDF_EXPORT_PATH_KINDS)[number]

export const PDF_EXPORT_PATH_LABELS: Record<PdfExportPathKind, string> = {
  sheets: '雪櫃／客戶雪櫃／油表 PDF（共用資料夾）',
  transfer: '過貨表 PDF',
}

export function pdfExportPathKey(kind: PdfExportPathKind) {
  return `pdf.export_root.${kind}` as const
}

export type YardPdfExportPaths = Record<PdfExportPathKind, string>

export function emptyYardPdfExportPaths(): YardPdfExportPaths {
  return {
    sheets: '',
    transfer: '',
  }
}

export function transferExportRootStorageKey(yard: string) {
  return `dcs.pdf.export_root.transfer.${yard}`
}

/** Remembered root for 雪櫃表+客戶雪櫃表+油表 bundle export. */
export function sheetBundleExportRootStorageKey(yard: string) {
  return `dcs.pdf.export_root.sheets.${yard}`
}

/**
 * Year / month folder segments under an export root (sheets or transfer).
 * Example: 2026-03-01 → ['2026', '03'] — first export of a new month/year creates the folders.
 */
export function exportDateFolderSegments(date: string): string[] {
  const [year, month] = date.split('-')
  if (!year || !month) return []
  return [year, month]
}
