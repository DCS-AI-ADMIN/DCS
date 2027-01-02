'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  checkInterimSheetMissing,
  fillInterimEstimatedReadings,
} from '@/app/(app)/[yard]/closing/actions'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type FillChoice = 'fill' | 'skip' | 'cancel'

type InterimFillGateValue = {
  pending: boolean
  run: () => Promise<boolean>
}

const InterimFillContext = createContext<InterimFillGateValue | null>(null)

export function InterimFillGateProvider({
  yard,
  date,
  canFill,
  children,
}: {
  yard: string
  date: string
  canFill: boolean
  children: ReactNode
}) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [open, setOpen] = useState(false)
  const [missing, setMissing] = useState(0)
  const [lastSlot, setLastSlot] = useState<string | null>(null)
  const [asOf, setAsOf] = useState('')
  const resolver = useRef<((choice: FillChoice) => void) | null>(null)
  const running = useRef(false)

  const ask = useCallback((nextMissing: number, nextLastSlot: string | null, nextAsOf: string) => {
    setMissing(nextMissing)
    setLastSlot(nextLastSlot)
    setAsOf(nextAsOf)
    setOpen(true)
    return new Promise<FillChoice>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const finish = useCallback((choice: FillChoice) => {
    const resolve = resolver.current
    resolver.current = null
    setOpen(false)
    resolve?.(choice)
  }, [])

  const run = useCallback(async () => {
    if (running.current) return false
    running.current = true
    setPending(true)
    try {
      const check = await checkInterimSheetMissing(yard, date)
      if (check.error) {
        toast.error(check.error)
        return false
      }
      if (!check.missing) return true

      setPending(false)
      const choice = await ask(check.missing, check.lastSlot ?? null, check.asOf ?? '')
      if (choice === 'cancel') return false
      if (choice === 'skip') return true
      if (!canFill) {
        toast.error('冇權限補自動數據。')
        return false
      }

      setPending(true)
      const filled = await fillInterimEstimatedReadings(yard, date)
      if (filled.error) {
        toast.error(filled.error)
        return false
      }
      if (filled.ok) toast.success(filled.ok)
      router.refresh()
      return true
    } finally {
      running.current = false
      setPending(false)
    }
  }, [ask, canFill, date, router, yard])

  const value = useMemo(() => ({ pending, run }), [pending, run])
  const lastLabel = lastSlot ?? asOf

  return (
    <InterimFillContext.Provider value={value}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && resolver.current) finish('cancel')
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>是否補自動數據？</DialogTitle>
            <DialogDescription>
              截至 {asOf || '而家'} 成個場仍欠 {missing} 格溫度。補數只會寫入至 {lastLabel}
              ，之後時段保持空白。唔補都照出表，未抄格留空白。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => finish('cancel')}>
              取消
            </Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => finish('skip')}>
              唔補，照出表
            </Button>
            {canFill && (
              <Button type="button" disabled={pending} onClick={() => finish('fill')}>
                補並出表
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </InterimFillContext.Provider>
  )
}

export function useInterimFillGate() {
  return useContext(InterimFillContext)
}

export async function openInterimExport(
  href: string,
  gate: InterimFillGateValue | null,
  opts?: { newTab?: boolean },
) {
  if (gate) {
    const ok = await gate.run()
    if (!ok) return
  }
  if (opts?.newTab) {
    window.open(href, '_blank', 'noopener')
    return
  }
  window.location.assign(href)
}
