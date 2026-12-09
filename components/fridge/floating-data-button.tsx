'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Sparkles, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { generateFloatingData } from '@/app/(app)/[yard]/fridge/actions'
import { slotKey } from '@/lib/dates'
import { estimateFromSetPoint } from '@/lib/fridge-estimate'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'

function fmtTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const h = String(d.getHours()).padStart(2, '0')
  const m = String(d.getMinutes()).padStart(2, '0')
  return `${h}:${m}`
}

export function FloatingDataButton({
  yard,
  date,
  rows,
  slots,
  disabled,
}: {
  yard: string
  date: string
  rows: FridgeRow[]
  slots: SheetSlot[]
  disabled?: boolean
}) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  async function handleGenerate() {
    if (disabled || loading) return

    const items: Array<{ logId: string; slot: string; value: number }> = []
    let skippedNoSetPoint = 0
    let skippedBroken = 0

    for (const row of rows) {
      if (!row.broken && row.set_point === null) {
        skippedNoSetPoint++
        continue
      }

      const exited = Boolean(row.exit_at) || Boolean(row.exit_date)
      const exitTime = exited && row.exit_at ? fmtTime(row.exit_at) : null
      const entryTime = row.entry_date === date && row.entry_at ? fmtTime(row.entry_at) : null
      let brokenNeedsManual = false

      for (const s of slots) {
        const key = slotKey(s.slot_time)

        // Skip if before entry (<NIL>) or after exit ((OUT))
        const isOut = exitTime != null && key > exitTime
        const isNil = !isOut && entryTime != null && key < entryTime
        if (isOut || isNil) continue

        const reading = row.readings[key] || row.readings[s.slot_time]
        const hasManualReading =
          Boolean(reading) &&
          (reading.value !== null || reading.status !== 'normal' || Boolean(reading.confirmed)) &&
          !Boolean(reading.isEstimated)

        // Keep manual input intact (numeric values, non-normal status, confirmed normal); only fill unentered (null/blank) or existing estimated fields
        if (hasManualReading) continue
        if (row.broken) {
          brokenNeedsManual = true
          continue
        }
        if (row.set_point === null) continue

        items.push({
          logId: row.id,
          slot: s.slot_time,
          value: estimateFromSetPoint(row.set_point),
        })
      }
      if (brokenNeedsManual) skippedBroken++
    }

    if (items.length === 0) {
      if (skippedBroken > 0) {
        toast.info(`${skippedBroken} 隻壞櫃不會估算，請人手輸入溫度。`)
      } else if (skippedNoSetPoint > 0 && rows.length === skippedNoSetPoint) {
        toast.info('因目前場內雪櫃皆未設定 Set Point，無法進行估算。')
      } else {
        toast.info('現時沒有需要估算的空白溫度欄位。')
      }
      return
    }

    setLoading(true)
    const res = await generateFloatingData(yard, date, items)
    setLoading(false)

    if (res.error) {
      toast.error(res.error)
    } else {
      const note = skippedBroken > 0 ? ` ${skippedBroken} 隻壞櫃未估算，請人手輸入溫度。` : ''
      toast.success(`${res.ok || `已自動填入 ${items.length} 個估算溫度`}${note}`)
      window.location.reload()
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled || loading}
      onClick={handleGenerate}
      title="根據 Set Point 自動為空白欄位填入自動估算溫度（不會覆蓋人手輸入）"
      className="gap-1.5 border-dashed border-primary/40 text-primary hover:bg-primary/10 hover:text-primary"
    >
      {loading ? (
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
      ) : (
        <Sparkles className="size-4 text-amber-500" aria-hidden="true" />
      )}
      自動數據
    </Button>
  )
}
