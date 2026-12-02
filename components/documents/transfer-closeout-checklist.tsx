'use client'

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

type StepId = 'preview' | 'export' | 'photos' | 'whatsapp'

const STEPS: { id: StepId; label: string; hint: string }[] = [
  { id: 'preview', label: '核對過貨總覽 PDF', hint: '先預覽／列印確認資料' },
  { id: 'export', label: '匯出／下載客戶 PDF', hint: '寫入本機總檔或下載 ZIP' },
  { id: 'photos', label: '放入過貨相', hint: '人手放入同一客戶／日期資料夾' },
  { id: 'whatsapp', label: 'WhatsApp 發送', hint: '按客戶發送 PDF＋相' },
]

function storageKey(yard: string, date: string) {
  return `dcs.transfer.closeout.${yard}.${date}`
}

export function TransferCloseoutChecklist({
  yard,
  date,
}: {
  yard: string
  date: string
}) {
  const [done, setDone] = useState<Record<StepId, boolean>>({
    preview: false,
    export: false,
    photos: false,
    whatsapp: false,
  })

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey(yard, date))
      if (!raw) return
      const parsed = JSON.parse(raw) as Partial<Record<StepId, boolean>>
      setDone((prev) => ({ ...prev, ...parsed }))
    } catch {
      /* ignore */
    }
  }, [yard, date])

  function toggle(id: StepId) {
    setDone((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      localStorage.setItem(storageKey(yard, date), JSON.stringify(next))
      return next
    })
  }

  const finished = STEPS.filter((s) => done[s.id]).length

  return (
    <div className="rounded-lg border bg-muted/20 px-3 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">過貨收尾檢查清單</h3>
        <span className="text-xs text-muted-foreground">
          {finished}/{STEPS.length}
        </span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {STEPS.map((step, i) => (
          <li key={step.id}>
            <label className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-1 hover:bg-accent/40">
              <input
                type="checkbox"
                className="mt-1"
                checked={done[step.id]}
                onChange={() => toggle(step.id)}
              />
              <span className="min-w-0">
                <span className={cn('text-sm', done[step.id] && 'text-muted-foreground line-through')}>
                  {i + 1}. {step.label}
                </span>
                <span className="block text-xs text-muted-foreground">{step.hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
