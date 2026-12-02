'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { CheckCircle2, ImageUp, Info, Loader2, MapPin, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  extractFridgePositions,
  recordOcrUpload,
  type ExtractedSlot,
} from '@/app/(app)/[yard]/routes/ai-actions'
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

function buildRows(
  extracted: ExtractedSlot[],
  positions: RoutePosition[],
  unplaced: LiveContainer[],
  bays: Bay[],
): Row[] {
  const byNo = new Map(extracted.map((s) => [normalise(s.containerNo), s]))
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
}

function ManualPlaceRow({
  row,
  error,
  yard,
  date,
  bays,
  onPlaced,
}: {
  row: Row
  error?: string
  yard: string
  date: string
  bays: Bay[]
  onPlaced: (logId: string) => void
}) {
  const router = useRouter()
  const initial = row.proposed ?? row.current
  const [bay, setBay] = useState(
    bays.find((b) => b.code === initial?.bay)?.code ?? bays[0]?.code ?? '',
  )
  const [rowNo, setRowNo] = useState(String(initial?.row ?? 1))
  const [tier, setTier] = useState(String(initial?.tier ?? 1))
  const [pending, startPlace] = useTransition()
  const [localError, setLocalError] = useState<string>()

  const place = () => {
    const slot = { containerNo: row.containerNo, bay, row: Number(rowNo), tier: Number(tier) }
    if (!Number.isInteger(slot.row) || !Number.isInteger(slot.tier)) {
      setLocalError('行同樓要係整數')
      return
    }
    const invalid = validate(slot, bays)
    if (invalid) {
      setLocalError(invalid)
      return
    }
    startPlace(async () => {
      const res = row.positionId
        ? await movePosition({ yard, date, id: row.positionId, bay, row: slot.row, tier: slot.tier })
        : await placeContainer({ yard, date, bay, row: slot.row, tier: slot.tier, logId: row.logId })
      if ('error' in res) {
        setLocalError(res.error ?? '擺位失敗')
        return
      }
      toast.success(`${row.containerNo} 已擺入 ${bay}-${slot.row}-${slot.tier}`)
      onPlaced(row.logId)
      router.refresh()
    })
  }

  const message = localError ?? error ?? (!row.proposed ? '截圖搵唔到' : undefined)
  const fieldClass =
    'h-9 rounded-md border border-input bg-background px-2 text-center font-mono text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

  return (
    <tr className={cn((localError || error) && 'bg-destructive/5')}>
      <td className="px-3 py-2 font-mono font-semibold">
        {row.containerNo}
        {message && (
          <span
            className={cn(
              'block font-sans text-xs font-normal',
              localError || error ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {message}
          </span>
        )}
      </td>
      <td className="px-3 py-2 text-center">
        <select
          value={bay}
          onChange={(e) => setBay(e.target.value)}
          aria-label={`${row.containerNo} 底`}
          className={cn(fieldClass, 'w-20')}
        >
          {bays.map((b) => (
            <option key={b.code} value={b.code}>
              {b.code}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2 text-center">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          value={rowNo}
          onChange={(e) => setRowNo(e.target.value)}
          aria-label={`${row.containerNo} 行`}
          className={cn(fieldClass, 'w-16')}
        />
      </td>
      <td className="px-3 py-2 text-center">
        <input
          type="number"
          inputMode="numeric"
          min={1}
          value={tier}
          onChange={(e) => setTier(e.target.value)}
          aria-label={`${row.containerNo} 樓`}
          className={cn(fieldClass, 'w-16')}
        />
      </td>
      <td className="px-3 py-2 text-right">
        <Button size="sm" onClick={place} disabled={pending || !bay}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
          擺位
        </Button>
      </td>
    </tr>
  )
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

  const [failures, setFailures] = useState<Map<string, string>>(new Map())

  const rows = useMemo<Row[]>(
    () => buildRows(extracted ?? [], positions, unplaced, bays),
    [extracted, positions, unplaced, bays],
  )

  const exceptions = useMemo(
    () =>
      rows.filter((r) => {
        if (r.invalid || failures.has(r.logId)) return true
        if (r.proposed && sameSlot(r.current, r.proposed)) return false
        return !r.current
      }),
    [rows, failures],
  )

  const clearFailure = (logId: string) =>
    setFailures((prev) => {
      if (!prev.has(logId)) return prev
      const next = new Map(prev)
      next.delete(logId)
      return next
    })

  const unknown = useMemo(() => {
    if (!extracted) return []
    const known = new Set(rows.map((r) => normalise(r.containerNo)))
    return extracted.filter((s) => !known.has(normalise(s.containerNo))).map((s) => normalise(s.containerNo))
  }, [extracted, rows])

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
    const image = file.dataUrl
    startExtract(async () => {
      const res = await extractFridgePositions({ image, bayCodes: bays.map((b) => b.code) })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      setFailures(new Map())
      setExtracted(res.items)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      const pending = buildRows(res.items, positions, unplaced, bays).filter(
        (r) => r.proposed && !r.invalid && !sameSlot(r.current, r.proposed),
      )
      if (pending.length === 0) {
        void recordOcrUpload({
          yard,
          date,
          image,
          candidates: res.items,
          applied: false,
        }).then((ocr) => {
          if ('error' in ocr) console.error('[routes] ocr archive skipped', ocr.error)
        })
        toast.info(`辨識到 ${res.items.length} 隻雪櫃，冇位置要更新`)
        return
      }
      startSave(() => apply(pending, image, res.items))
    })
  }

  const apply = async (pending: Row[], image: string, candidates: ExtractedSlot[]) => {
    let ocrUploadId: string | undefined
    const archived = await recordOcrUpload({
      yard,
      date,
      image,
      candidates,
      applied: true,
    })
    if ('error' in archived) {
      console.error('[routes] ocr archive failed', archived.error)
      toast.error(`位置會寫入，但 OCR 備查失敗：${archived.error}`)
    } else {
      ocrUploadId = archived.id
    }

    let queue = pending
    let done = 0
    const lastError = new Map<string, string>()
    // Swaps fail until the other container has moved out, so retry the leftovers a few rounds.
    for (let round = 0; round < 3 && queue.length > 0; round++) {
      const failed: Row[] = []
      for (const r of queue) {
        const p = r.proposed!
        const ocr = ocrUploadId ? ({ source: 'ocr' as const, ocrUploadId } as const) : {}
        const res = r.positionId
          ? await movePosition({ yard, date, id: r.positionId, bay: p.bay, row: p.row, tier: p.tier, ...ocr })
          : await placeContainer({ yard, date, bay: p.bay, row: p.row, tier: p.tier, logId: r.logId, ...ocr })
        if ('error' in res) {
          failed.push(r)
          lastError.set(r.logId, res.error ?? '寫入失敗')
        } else {
          done++
          lastError.delete(r.logId)
        }
      }
      if (failed.length === queue.length) break
      queue = failed
    }
    setFailures(lastError)
    if (done > 0) toast.success(`已自動寫入 ${done} 隻櫃嘅位置`)
    if (lastError.size > 0) toast.error(`${lastError.size} 隻櫃寫入失敗，請睇下表`)
    router.refresh()
  }

  const reset = () => {
    setFile(null)
    setExtracted(null)
    setFailures(new Map())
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
          {extracting || saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4" aria-hidden="true" />}
          {extracting ? '辨識中…' : saving ? '寫入中…' : 'AI 提取並寫入'}
        </Button>
      </div>

      <p className="flex items-start gap-2 rounded-md bg-primary/10 px-3 py-2 text-xs leading-relaxed text-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="text-pretty">
          提示：本功能設立於雪櫃列表清單內。Gemini AI 將自動讀取截圖中的淺藍色區域（雪櫃），只辨識雪櫃櫃號，並自動寫入此清單對應的底、行、樓位置。
        </span>
      </p>

      {extracted && !saving && (
        <div className="flex flex-col gap-3">
          {exceptions.length === 0 ? (
            <p className="flex items-center gap-2 rounded-md bg-primary/10 px-3 py-2 text-sm text-foreground">
              <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
              所有雪櫃已成功擺位
            </p>
          ) : (
            <>
              <h3 className="text-sm font-medium">
                未擺位櫃號 <span className="tabular-nums text-muted-foreground">({exceptions.length})</span>
              </h3>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-left font-medium">櫃號</th>
                      <th scope="col" className="px-3 py-2 text-center font-medium">底</th>
                      <th scope="col" className="px-3 py-2 text-center font-medium">行</th>
                      <th scope="col" className="px-3 py-2 text-center font-medium">樓</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        <span className="sr-only">操作</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {exceptions.map((r) => (
                      <ManualPlaceRow
                        key={r.logId}
                        row={r}
                        error={r.invalid ?? failures.get(r.logId)}
                        yard={yard}
                        date={date}
                        bays={bays}
                        onPlaced={clearFailure}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {unknown.length > 0 && (
            <p className="text-xs text-muted-foreground">
              以下櫃號唔喺在場清單，已略過：<span className="font-mono">{unknown.join('、')}</span>
            </p>
          )}

          <div className="flex justify-end">
            <Button variant="outline" onClick={reset} disabled={saving}>
              關閉
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
