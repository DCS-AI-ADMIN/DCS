'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { FolderOutput } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  canUseDirectoryPicker,
  downloadBlob,
  exportTransfersAsZip,
  exportTransfersToDirectory,
  getRememberedExportRoot,
  rememberChosenDirectory,
  type TransferExportCustomer,
} from '@/lib/transfer-export'

export function TransferExportButton({
  yard,
  date,
  customers,
}: {
  yard: string
  date: string
  customers: TransferExportCustomer[]
}) {
  const [pending, start] = useTransition()
  const [hint, setHint] = useState(() => getRememberedExportRoot())

  if (customers.length === 0) return null

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      title={`匯出到本機總檔（建議：${hint}）。會建 客戶/日期/ 並放入 PDF；相請人手放同一資料夾。`}
      onClick={() => {
        start(async () => {
          try {
            if (canUseDirectoryPicker()) {
              // @ts-expect-error File System Access API
              const root = (await window.showDirectoryPicker({ mode: 'readwrite' })) as FileSystemDirectoryHandle
              const remembered = rememberChosenDirectory(hint, root.name)
              setHint(remembered)
              await exportTransfersToDirectory(yard, date, customers, root)
              toast.success(`已寫入 ${customers.length} 份過貨 PDF 到「${root.name}」（客戶/日期）。相請人手放入同一資料夾。`)
              return
            }
            const zip = await exportTransfersAsZip(yard, date, customers)
            downloadBlob(zip, `過貨總檔_${date}_${yard}.zip`)
            toast.success('已下載 ZIP：解壓到過貨總檔根目錄即可（客戶/日期/PDF）。')
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return
            console.error('[transfer.export]', err)
            try {
              const zip = await exportTransfersAsZip(yard, date, customers)
              downloadBlob(zip, `過貨總檔_${date}_${yard}.zip`)
              toast.message('改用 ZIP 下載', {
                description: '解壓到 OneDrive 過貨總檔根目錄即可。',
              })
            } catch (zipErr) {
              toast.error(zipErr instanceof Error ? zipErr.message : '匯出失敗')
            }
          }
        })
      }}
    >
      <FolderOutput className="size-4" aria-hidden="true" />
      {pending ? '匯出中…' : '匯出本機總檔'}
    </Button>
  )
}
