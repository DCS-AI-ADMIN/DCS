'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  DEFAULT_TRANSFER_EXPORT_ROOT,
  getRememberedExportRoot,
  rememberExportRoot,
} from '@/lib/transfer-export'

/** Remembers the preferred OneDrive 過貨總檔 path in this browser (hint for operators). */
export function TransferExportRootForm() {
  const [value, setValue] = useState(DEFAULT_TRANSFER_EXPORT_ROOT)

  useEffect(() => {
    setValue(getRememberedExportRoot())
  }, [])

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        rememberExportRoot(value)
        toast.success('已記住本機過貨總檔路徑（此瀏覽器）')
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="transfer-export-root">過貨總檔本機根目錄</Label>
        <Input
          id="transfer-export-root"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="h-10 font-mono text-sm"
          placeholder={DEFAULT_TRANSFER_EXPORT_ROOT}
        />
        <p className="text-xs text-muted-foreground">
          匯出時用「選擇資料夾」指向呢個目錄（例如 OneDrive\過貨總檔）。系統會建「客戶／日期」並放入 PDF；相請人手放同一日期資料夾，用 WhatsApp
          發送。雲端伺服器寫唔到你部機，所以要喺瀏覽器授權。
        </p>
      </div>
      <Button type="submit" variant="outline" className="self-start">
        儲存路徑提示
      </Button>
    </form>
  )
}
