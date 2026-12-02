'use client'

import { useActionState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { saveYardPdfPaths, type YardSettingsState } from '@/app/(app)/settings/yards/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  PDF_EXPORT_PATH_KINDS,
  PDF_EXPORT_PATH_LABELS,
  type YardPdfExportPaths,
} from '@/lib/pdf-export-paths'
import { rememberSheetBundleRoot } from '@/lib/sheet-pdf-export'
import { rememberExportRoot } from '@/lib/transfer-export'

export function YardPdfPathsForm({
  yardCode,
  yardName,
  paths,
}: {
  yardCode: string
  yardName: string
  paths: YardPdfExportPaths
}) {
  const [state, action, pending] = useActionState<YardSettingsState, FormData>(saveYardPdfPaths, {})
  const handled = useRef<YardSettingsState | null>(null)
  const p = `pdf-${yardCode}`
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      const form = formRef.current
      const fd = form ? new FormData(form) : null
      const sheetsPath = fd ? String(fd.get('path_sheets') ?? '').trim() : paths.sheets
      const transferPath = fd ? String(fd.get('path_transfer') ?? '').trim() : paths.transfer
      rememberSheetBundleRoot(yardCode, sheetsPath)
      rememberExportRoot(yardCode, transferPath)
      toast.success(state.ok)
    }
  }, [state, yardCode, paths.sheets, paths.transfer])

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="code" value={yardCode} />

      <p className="text-xs text-muted-foreground">
        為 {yardName}（{yardCode}）設定本機根目錄。「匯出雪櫃／油表」會寫入共用資料夾入面嘅「年份／月份」子資料夾（例如 2026\03）；新月或新年第一次匯出會自動開資料夾。「匯出過貨表」用過貨路徑。雲端寫唔到你部機，實際寫入仍要喺瀏覽器揀資料夾授權。
      </p>

      <div className="grid gap-4">
        {PDF_EXPORT_PATH_KINDS.map((kind) => (
          <div key={kind} className="flex flex-col gap-2">
            <Label htmlFor={`${p}-${kind}`}>{PDF_EXPORT_PATH_LABELS[kind]}</Label>
            <Input
              id={`${p}-${kind}`}
              name={`path_${kind}`}
              defaultValue={paths[kind]}
              className="h-10 font-mono text-sm"
              placeholder={
                kind === 'sheets'
                  ? `例如 C:\\Users\\...\\${yardCode}\\日常表`
                  : `例如 C:\\Users\\...\\${yardCode}\\過貨總檔`
              }
              autoComplete="off"
            />
          </div>
        ))}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} variant="outline" className="w-fit">
        {pending ? '儲存中…' : '儲存 PDF 路徑'}
      </Button>
    </form>
  )
}
