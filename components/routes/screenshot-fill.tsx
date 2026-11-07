'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ImageUp, Info, Loader2, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { extractFridgePositions, type ExtractedSlot } from '@/app/(app)/[yard]/routes/ai-actions'
import { movePosition, placeContainer } from '@/app/(app)/[yard]/routes/actions'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'
import { cn } from '@/lib/utils'

const MAX_EDGE = 2000

type Row = {
  logId: string
  containerNo: string
  positionId?: string
  current?: { bay: string; row: number; tier: number }
  proposed?: { bay: string; row: number; tier: number }
  invalid?: string
}

const normalise = (no: string) => no.toUpperCase().replace(/\s/g, '')
const sameSlot = (a?: Row['current'], b?: Row['current']) =>
  !!a && !!b && a.bay === b.bay && a.row === b.row && a.tier === b.tier

function downscale(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('load failed'))
    }
    img.src = url
  })
}

function validate(slot: ExtractedSlot, bays: Bay[]): string | undefined {
  const bay = bays.find((b) => b.code.toUpperCase() === slot.bay.toUpperCase())
  if (!bay) return `冇 ${slot.bay} 呢個底`
  if (slot.row < 1 || slot.row > bay.rowCount) return `${bay.code} 冇第 ${slot.row} 行`
  const maxTier = slot.row === 1 ? bay.firstRowMaxTier : bay.maxTier
  if (slot.tier < 1 || slot.tier > maxTier) return `第 ${slot.row} 行最高 ${maxTier} 樓`
  return undefined
}

export function ScreenshotFill({
  yard,
  date,
  bays,
  positions,
  unplaced,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
}) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<{ name: string; dataUrl: string } | null>(null)
  const [extracted, setExtracted] = useState<ExtractedSlot[] | null>(null)
  const [extracting, startExtract] = useTransition()
  const [saving, startSave] = useTransition()
  const [dragOver, setDragOver] = useState(false)

  const rows = useMemo<Row[]>(() => {
    const byNo = new Map((extracted ?? []).map((s) => [normalise(s.containerNo), s]))
    const base: Row[] = [
      ...positions.map((p) => ({
        logId: p.logId,
        containerNo: p.containerNo,
        positionId: p.id,
        current: { bay: p.bay, row: p.row, tier: p.tier },
      })),
      ...unplaced.map((c) => ({ logId: c.id, containerNo: c.containerNo })),
    ]
    return base.map((r) => {
      const hit = byNo.get(normalise(r.containerNo))
      if (!hit) return r
      const bay = bays.find((b) => b.code.toUpperCase() === hit.bay.toUpperCase())
      return {
        ...r,
        proposed: { bay: bay?.code ?? hit.bay, row: hit.row, tier: hit.tier },
        invalid: validate(hit, bays),
      }
    })
  }, [extracted, positions, unplaced, bays])

  const unknown = useMemo(() => {
    if (!extracted) return []
    const known = new Set(rows.map((r) => normalise(r.containerNo)))
    return extracted.filter((s) => !known.has(normalise(s.containerNo))).map((s) => normalise(s.containerNo))
  }, [extracted, rows])

  const pending = rows.filter((r) => r.proposed && !r.invalid && !sameSlot(r.current, r.proposed))

  const loadFile = async (f: File | undefined) => {
    if (!f || !f.type.startsWith('image/')) {
      if (f) toast.error('只可以上載圖片')
      return
    }
    try {
      setFile({ name: f.name || '貼上嘅截圖', dataUrl: await downscale(f) })
      setExtracted(null)
    } catch {
      toast.error('讀唔到呢張圖片')
    }
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.type.startsWith('image/'))
      if (!item) return
      e.preventDefault()
      void loadFile(item.getAsFile() ?? undefined)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const extract = () => {
    if (!file) return
    startExtract(async () => {
      const res = await extractFridgePositions({ image: file.dataUrl, bayCodes: bays.map((b) => b.code) })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      setExtracted(res.items)
      toast.success(`辨識到 ${res.items.length} 隻雪櫃`)
    })
  }

  const apply = () => {
    startSave(async () => {
      let queue = pending
      let done = 0
      const errors: string[] = []
      // Swaps fail until the other container has moved out, so retry the leftovers a few rounds.
      for (let round = 0; round < 3 && queue.length > 0; round++) {
        const failed: Row[] = []
        for (const r of queue) {
          const p = r.proposed!
          const res = r.positionId
            ? await movePosition({ yard, date, id: r.positionId, bay: p.bay, row: p.row, tier: p.tier })
            : await placeContainer({ yard, date, bay: p.bay, row: p.row, tier: p.tier, logId: r.logId })
          if ('error' in res) {
            failed.push(r)
            if (round === 2 || queue.length === 1) errors.push(`${r.containerNo}：${res.error}`)
          } else done++
        }
        if (failed.length === queue.length) {
          errors.push(...failed.map((r) => `${r.containerNo}：寫入失敗`))
          break
        }
        queue = failed
      }
      if (done > 0) toast.success(`已寫入 ${done} 隻櫃嘅位置`)
      if (errors.length > 0) toast.error([...new Set(errors)].slice(0, 4).join('\n'))
      setExtracted(null)
      router.refresh()
    })
  }

  const reset = () => {
    setFile(null)
    setExtracted(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <section aria-labelledby="ai-fill-heading" className="flex flex-col gap-3 rounded-lg border bg-card p-4">
      <h2 id="ai-fill-heading" className="text-base font-semibold">
        截圖填位
      </h2>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
        <label
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            void loadFile(e.dataTransfer.files[0])
          }}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border-2 border-dashed px-4 py-3 transition-colors',
            dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/60',
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            onChange={(e) => void loadFile(e.target.files?.[0])}
          />
          {file ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={file.dataUrl} alt="已選截圖預覽" className="size-12 shrink-0 rounded border object-cover" />
          ) : (
            <ImageUp className="size-6 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">
              <kbd className="rounded border bg-muted px-1 font-mono text-xs">Ctrl + V</kbd> 貼上公司系統區域截圖，或點擊上載
            </span>
            <span className="truncate text-xs text-muted-foreground">{file ? file.name : '未選擇任何檔案'}</span>
          </span>
          {file && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                reset()
              }}
              className="ml-auto shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
              aria-label="移除截圖"
            >
              <X className="size-4" />
            </button>
          )}
        </label>

        <Button onClick={extract} disabled={!file || extracting || saving} className="h-auto min-h-11 sm:px-5">
          {extracting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
          {extracting ? '辨識中…' : 'AI 提取轉化'}
        </Button>
      </div>

      <p className="flex items-start gap-2 rounded-md bg-primary/10 px-3 py-2 text-xs leading-relaxed text-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="text-pretty">
          提示：本功能設立於雪櫃列表清單內。Gemini AI 將自動讀取截圖中的淺藍色區域（雪櫃），只辨識雪櫃櫃號，並自動寫入此清單對應的底、行、樓位置。
        </span>
      </p>

      {extracted && (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">櫃號</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">設備類型</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">底</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">行</th>
                  <th scope="col" className="px-3 py-2 text-center font-medium">樓</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => {
                  const changed = r.proposed && !r.invalid && !sameSlot(r.current, r.proposed)
                  return (
                    <tr key={r.logId} className={cn(changed && 'bg-primary/5', r.invalid && 'bg-destructive/5')}>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {r.containerNo}
                        {r.invalid && <span className="block font-sans text-xs font-normal text-destructive">{r.invalid}</span>}
                        {!r.proposed && <span className="block font-sans text-xs font-normal text-muted-foreground">截圖搵唔到</span>}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="size-2.5 rounded-sm bg-info/40" aria-hidden="true" />
                          雪櫃(淺藍)
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center font-mono">{r.proposed?.bay ?? '—'}</td>
                      <td className="px-3 py-2 text-center font-mono tabular-nums">{r.proposed?.row ?? '—'}</td>
                      <td className="px-3 py-2 text-center font-mono tabular-nums">{r.proposed?.tier ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {unknown.length > 0 && (
            <p className="text-xs text-muted-foreground">
              以下櫃號唔喺在場清單，已略過：<span className="font-mono">{unknown.join('、')}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" onClick={() => setExtracted(null)} disabled={saving}>
              取消
            </Button>
            <Button onClick={apply} disabled={pending.length === 0 || saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {pending.length === 0 ? '冇位置要更新' : `寫入路線圖（${pending.length}）`}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
