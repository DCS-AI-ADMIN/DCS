import 'server-only'
import { spreadsheetXml } from '@/lib/excel/response'
import { exportFileName } from '@/lib/export-file-name'
import { loadTransfersPage } from '@/lib/transfers'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  FREEZE_LABELS,
  STATUS_LABELS,
  sortTransfersForBoard,
} from '@/lib/transfer-types'

export async function buildTransferSheetExcel(yard: string, date: string) {
  const data = await loadTransfersPage(yard, date)
  const transfers = sortTransfersForBoard(data.transfers.filter((t) => t.status !== 'cancelled'))
  if (transfers.length === 0) return null

  const headers = [
    '編號',
    '狀態',
    '客戶',
    '日期模式',
    '櫃型',
    '對數',
    '對#',
    '原重',
    '過吉',
    '打凍',
    'Set Point',
  ]

  const rows: (string | number | null)[][] = []
  for (const t of transfers) {
    for (const p of t.pairs) {
      rows.push([
        t.transfer_no,
        STATUS_LABELS[t.status],
        t.customer_name,
        DATE_MODE_LABELS[t.date_mode],
        CONTAINER_TYPE_LABELS[t.container_type],
        t.quantity,
        p.pair_no,
        p.laden_container_no ?? '',
        p.empty_container_no ?? '',
        t.container_type === 'steel' || !p.freeze_choice ? '' : FREEZE_LABELS[p.freeze_choice],
        t.container_type === 'steel' ? '' : (p.set_point ?? ''),
      ])
    }
  }

  const xml = spreadsheetXml('過貨表', headers, rows)
  const displayName = exportFileName({ type: '過貨表', yard, date }, 'xls')
  return { xml, displayName }
}
