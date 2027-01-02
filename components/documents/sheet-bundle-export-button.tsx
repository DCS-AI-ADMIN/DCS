'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { FolderDown } from 'lucide-react'
import { useInterimFillGate } from '@/components/closing/interim-fill-gate'
import { Button } from '@/components/ui/button'
import {
  resolveWritableDirectoryHandle,
  setStoredDirectoryHandle,
  sheetDirectoryHandleKey,
} from '@/lib/directory-handle-store'
import { exportDateFolderSegments } from '@/lib/pdf-export-paths'
import {
  canUseDirectoryPicker,
  downloadBlob,
  exportSheetBundleAsZip,
  exportSheetBundleToDirectory,
  getRememberedSheetBundleRoot,
  rememberSheetBundleChosenDirectory,
  type SheetBundleCustomer,
} from '@/lib/sheet-pdf-export'

export function SheetBundleExportButton({
  yard,
  date,
  live = false,
  includeFuel,
  customers,
  configuredRoot = '',
  gateInterim = false,
}: {
  yard: string
  date: string
  live?: boolean
  includeFuel: boolean
  customers: SheetBundleCustomer[]
  /** Settings → 雪櫃／客戶雪櫃／油表共用資料夾 */
  configuredRoot?: string
  gateInterim?: boolean
}) {
  const gate = useInterimFillGate()
  const [pending, start] = useTransition()
  const [hint, setHint] = useState(() => getRememberedSheetBundleRoot(yard, configuredRoot))
  const dateFolder = exportDateFolderSegments(date).join('/')
  const hintLabel = hint || '設定內嘅雪櫃／油表共用資料夾'
  const handleKey = sheetDirectoryHandleKey(yard)

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      title={`一鍵匯出雪櫃表、客戶雪櫃表${includeFuel ? '、油表' : ''}到本機（建議：${hintLabel}）。首次揀資料夾後會記住；之後多數唔使再揀。按住 Shift 可重新揀。會寫入 ${dateFolder || '年/月'}。`}
      onClick={(e) => {
        const forcePick = e.shiftKey
        start(async () => {
          if (gateInterim) {
            const ok = gate ? await gate.run() : true
            if (!ok) return
          }
          const opts = { live, includeFuel, customers }
          try {
            if (canUseDirectoryPicker()) {
              let root = forcePick ? null : await resolveWritableDirectoryHandle(handleKey)
              if (!root) {
                // @ts-expect-error File System Access API
                root = (await window.showDirectoryPicker({ mode: 'readwrite' })) as FileSystemDirectoryHandle
                await setStoredDirectoryHandle(handleKey, root)
                const remembered = rememberSheetBundleChosenDirectory(yard, hint || configuredRoot, root.name)
                setHint(remembered)
              } else {
                rememberSheetBundleChosenDirectory(yard, hint || configuredRoot, root.name)
                setHint(getRememberedSheetBundleRoot(yard, configuredRoot) || root.name)
              }
              const { count, folder } = await exportSheetBundleToDirectory(yard, date, root, opts)
              toast.success(
                `已寫入 ${count} 份 PDF 到「${root.name}/${folder}」（雪櫃表／客戶雪櫃表${includeFuel ? '／油表' : ''}）。`,
              )
              return
            }
            const { count, folder, zip } = await exportSheetBundleAsZip(yard, date, opts)
            downloadBlob(zip, `雪櫃油表_${date}_${yard}.zip`)
            toast.success(
              hint
                ? `已下載 ${count} 份 ZIP：解壓到「${hint}」→ ${folder} 即可。`
                : `已下載 ${count} 份 ZIP：解壓到設定路徑 → ${folder} 即可。`,
            )
          } catch (err) {
            if (err instanceof DOMException && err.name === 'AbortError') return
            console.error('[sheet.bundle.export]', err)
            try {
              const { count, folder, zip } = await exportSheetBundleAsZip(yard, date, opts)
              downloadBlob(zip, `雪櫃油表_${date}_${yard}.zip`)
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
      <FolderDown className="size-4" aria-hidden="true" />
      {pending ? '匯出中…' : includeFuel ? '匯出雪櫃／油表' : '匯出雪櫃表'}
    </Button>
  )
}
