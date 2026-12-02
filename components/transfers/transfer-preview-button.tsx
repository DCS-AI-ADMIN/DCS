'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Eye, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

function previewUrl(yard: string, date: string, transferId: string, bust: number) {
  // live=1：即時資料；唔帶 download → Content-Disposition: inline（瀏覽器預覽，唔觸發下載）
  return `/${yard}/documents/transfers/${date}?live=1&id=${encodeURIComponent(transferId)}&_=${bust}`
}

export function TransferPreviewButton({
  yard,
  date,
  transferId,
  label,
  disabled = false,
  size = 'default',
  variant = 'outline',
}: {
  yard: string
  date: string
  transferId: string
  /** Shown in dialog title, e.g. #12 · 客戶名 */
  label?: string
  disabled?: boolean
  size?: 'default' | 'sm' | 'icon-sm'
  variant?: 'outline' | 'secondary' | 'ghost'
}) {
  const [open, setOpen] = useState(false)
  const [bust, setBust] = useState(0)
  const [loading, setLoading] = useState(false)

  const src = bust > 0 ? previewUrl(yard, date, transferId, bust) : null

  const openPreview = useCallback(() => {
    setLoading(true)
    setBust(Date.now())
    setOpen(true)
  }, [])

  useEffect(() => {
    if (!open) setLoading(false)
  }, [open])

  function handlePrint() {
    if (!src) return
    const popup = window.open(src, 'transfer-pdf-print')
    if (!popup) {
      toast.error('請允許彈出視窗以便列印')
      return
    }
    popup.focus()
    window.setTimeout(() => {
      try {
        popup.print()
      } catch {
        toast.message('請喺預覽視窗按 Ctrl+P 列印', { description: '唔使下載檔案。' })
      }
    }, 800)
  }

  return (
    <>
      <Button type="button" variant={variant} size={size} disabled={disabled} onClick={openPreview}>
        <Eye className="size-4" aria-hidden="true" />
        預覽
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton
          className="flex h-[min(92vh,960px)] w-[min(96vw,1120px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        >
          <DialogHeader className="shrink-0 gap-1 border-b px-4 py-3 pr-12 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <DialogTitle>{label ? `過貨預覽 · ${label}` : '過貨表預覽'}</DialogTitle>
              <DialogDescription>只預覽呢一份；可即時列印。檔案下載請到「文件」頁。</DialogDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={loading || !src} onClick={handlePrint}>
                <Printer className="size-4" aria-hidden="true" />
                列印
              </Button>
              <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={openPreview}>
                重新整理
              </Button>
            </div>
          </DialogHeader>

          <div className="relative min-h-0 flex-1 bg-muted/30">
            {loading && (
              <p className="absolute inset-x-0 top-6 z-10 text-center text-sm text-muted-foreground">
                正在產生 PDF…
              </p>
            )}
            {src && (
              <iframe
                key={src}
                title="過貨表 PDF 預覽"
                src={src}
                className="size-full border-0 bg-background"
                onLoad={() => setLoading(false)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
