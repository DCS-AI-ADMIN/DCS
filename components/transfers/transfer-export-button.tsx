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
import { exportDateFolderSegments } from '@/lib/pdf-export-paths'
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
  const dateFolder = exportDateFolderSegments(date).join('/')

  if (customers.length === 0) return null

  const hintLabel = hint || '設定內嘅過貨表路徑'

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      title={`匯出過貨表 PDF 到本機（建議：${hintLabel}）。首次揀資料夾後會記住；之後多數唔使再揀。按住 Shift 可重新揀。會寫入 ${dateFolder || '年/月'}；新月／新年首次匯出會自動開資料夾。`}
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
              const { count, folder } = await exportTransfersToDirectory(yard, date, customers, root)
              toast.success(
                `已寫入 ${count} 份過貨 PDF 到「${root.name}/${folder}」。相請人手放入同一月份資料夾。`,
              )
              return
            }
            const { count, folder, zip } = await exportTransfersAsZip(yard, date, customers)
            downloadBlob(zip, `過貨表_${date}_${yard}.zip`)
            toast.success(
              hint
                ? `已下載 ${count} 份 ZIP：解壓到「${hint}」→ ${folder} 即可。`
                : `已下載 ${count} 份 ZIP：解壓到設定路徑 → ${folder} 即可。`,
            )
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return
            console.error('[transfer.export]', err)
            try {
              const { count, folder, zip } = await exportTransfersAsZip(yard, date, customers)
              downloadBlob(zip, `過貨表_${date}_${yard}.zip`)
              toast.message('改用 ZIP 下載', {
                description: hint
                  ? `已打包 ${count} 份，解壓到「${hint}」→ ${folder} 即可。`
                  : `已打包 ${count} 份，解壓到設定路徑 → ${folder} 即可。`,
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
