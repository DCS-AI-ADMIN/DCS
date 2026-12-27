'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  cancelAutoClose,
  getAutoCloseStatus,
  runAutoCloseNow,
  type AutoCloseStatus,
} from '@/app/(app)/closing-auto-actions'
import { fmtDate, hkToday, isAutoCloseCountdownWindow, secondsUntilHkMidnight } from '@/lib/dates'

function formatRemain(total: number) {
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function AutoCloseWatcher() {
  const router = useRouter()
  const [status, setStatus] = useState<AutoCloseStatus | null>(null)
  const [remain, setRemain] = useState(() => secondsUntilHkMidnight())
  const [pending, start] = useTransition()
  const running = useRef(false)
  const todayRef = useRef(hkToday())

  const refreshStatus = async () => {
    try {
      const next = await getAutoCloseStatus()
      setStatus(next)
      return next
    } catch {
      return null
    }
  }

  const runDue = async () => {
    if (running.current) return
    running.current = true
    try {
      const res = await runAutoCloseNow()
      if (res.error) toast.error(res.error)
      else if (res.closed) {
        toast.success(res.ok ?? '已自動埋數')
        router.refresh()
      }
      await refreshStatus()
    } finally {
      running.current = false
    }
  }

  useEffect(() => {
    void refreshStatus()
    const poll = window.setInterval(() => {
      void refreshStatus()
    }, 15000)
    return () => window.clearInterval(poll)
  }, [])

  useEffect(() => {
    const tick = window.setInterval(() => {
      setRemain(secondsUntilHkMidnight())
      const today = hkToday()
      if (today !== todayRef.current) {
        todayRef.current = today
        void runDue()
      }
    }, 1000)
    return () => window.clearInterval(tick)
  }, [])

  useEffect(() => {
    if (!status) return
    if (status.overdue.length > 0 || status.pendingMail > 0) void runDue()
  }, [status?.overdue.length, status?.pendingMail])

  const items = status?.countdown ?? []
  const open = items.length > 0 && isAutoCloseCountdownWindow()

  const cancelAll = () =>
    start(async () => {
      for (const item of items) {
        const res = await cancelAutoClose(item.yard, item.date)
        if (res.error) {
          toast.error(res.error)
          return
        }
      }
      toast.success('已取消今晚自動埋數')
      await refreshStatus()
    })

  return (
    <Dialog open={open} onOpenChange={() => undefined}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>未埋數，{formatRemain(remain)} 後自動埋數</DialogTitle>
          <DialogDescription>
            而家已過 23:51，下列日子仍未埋數。倒數完即翌日 00:00 會自動埋雪櫃表同油表，並寄出所有應發電郵。如未揀使用者，會自動填「未設定」。
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1 text-sm">
          {items.map((item) => (
            <li key={`${item.yard}-${item.date}`}>
              {item.yardName} · {fmtDate(item.date)}
            </li>
          ))}
        </ul>
        <p className="font-mono text-3xl font-semibold tabular-nums">{formatRemain(remain)}</p>
        <DialogFooter>
          {status?.canCancel ? (
            <Button type="button" variant="outline" onClick={cancelAll} disabled={pending}>
              {pending ? '取消中…' : '取消自動埋數'}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">只讀帳戶唔可以取消自動埋數。</p>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
