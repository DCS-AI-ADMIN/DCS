'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { FolderOutput } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  resolveWritableDirectoryHandle,
  setStoredDirectoryHandle,
  transferDirectoryHandleKey,
} from '@/lib/directory-handle-store'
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
  configuredRoot = '',
}: {
  yard: string
  date: string
  customers: TransferExportCustomer[]
  /** From settings → 本機 PDF 路徑 → 過貨表 */
  configuredRoot?: string
}) {
  const [pending, start] = useTransition()
  const [hint, setHint] = useState(() => getRememberedExportRoot(yard, configuredRoot))
  const handleKey = transferDirectoryHandleKey(yard)

  if (customers.length === 0) return null

  const hintLabel = hint || '設定內嘅過貨表路徑'

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      title={`匯出過貨表 PDF 到本機（建議：${hintLabel}）。首次揀資料夾後會記住；之後多數唔使再揀。按住 Shift 可重新揀。會建 客戶/日期/。`}
      onClick={(e) => {
        const forcePick = e.shiftKey
        start(async () => {
          try {
            if (canUseDirectoryPicker()) {
              let root = forcePick ? null : await resolveWritableDirectoryHandle(handleKey)
              if (!root) {
                // @ts-expect-error File System Access API
                root = (await window.showDirectoryPicker({ mode: 'readwrite' })) as FileSystemDirectoryHandle
                await setStoredDirectoryHandle(handleKey, root)
                const remembered = rememberChosenDirectory(yard, hint || configuredRoot, root.name)
                setHint(remembered)
              } else {
                rememberChosenDirectory(yard, hint || configuredRoot, root.name)
                setHint(getRememberedExportRoot(yard, configuredRoot) || root.name)
              }
              await exportTransfersToDirectory(yard, date, customers, root)
              toast.success(`已寫入 ${customers.length} 份過貨 PDF 到「${root.name}」（客戶/日期）。相請人手放入同一資料夾。`)
              return
            }
            const zip = await exportTransfersAsZip(yard, date, customers)
            downloadBlob(zip, `過貨表_${date}_${yard}.zip`)
            toast.success(
              hint
                ? `已下載 ZIP：解壓到「${hint}」即可（客戶/日期/PDF）。`
                : '已下載 ZIP：解壓到設定嘅過貨表路徑即可（客戶/日期/PDF）。',
            )
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return
            console.error('[transfer.export]', err)
            try {
              const zip = await exportTransfersAsZip(yard, date, customers)
              downloadBlob(zip, `過貨表_${date}_${yard}.zip`)
              toast.message('改用 ZIP 下載', {
                description: hint
                  ? `解壓到「${hint}」即可。`
                  : '解壓到設定內嘅過貨表路徑即可。',
              })
            } catch (zipErr) {
              toast.error(zipErr instanceof Error ? zipErr.message : '匯出失敗')
            }
          }
        })
      }}
    >
      <FolderOutput className="size-4" aria-hidden="true" />
      {pending ? '匯出中…' : '匯出過貨表'}
    </Button>
  )
}
