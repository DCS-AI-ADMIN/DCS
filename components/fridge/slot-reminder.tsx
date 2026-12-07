'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Bell, BellRing, CheckCheck, ListOrdered } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { confirmSlotNormal } from '@/app/(app)/[yard]/fridge/actions'
import { slotToParam } from '@/lib/fridge-params'
import { cn } from '@/lib/utils'

const hkFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Hong_Kong',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function hkNow() {
  const parts = Object.fromEntries(hkFormatter.formatToParts(new Date()).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

export function SlotReminder({
  yard,
  date,
  slots,
  missingBySlot,
  editable,
}: {
  yard: string
  date: string
  slots: string[]
  missingBySlot: Record<string, string[]>
  editable: boolean
}) {
  const missingOf = (slot: string) => missingBySlot[slot] ?? []
  const [now, setNow] = useState<{ date: string; time: string } | null>(null)
  const [notifyOn, setNotifyOn] = useState(false)
  const [target, setTarget] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const announced = useRef<string | null>(null)
  const router = useRouter()

  useEffect(() => {
    setNow(hkNow())
    setNotifyOn(typeof Notification !== 'undefined' && Notification.permission === 'granted')
    const id = setInterval(() => setNow(hkNow()), 20_000)
    return () => clearInterval(id)
  }, [])

  const isToday = now?.date === date
  const isPastDay = now !== null && date < now.date
  const passed = isPastDay ? slots : isToday ? slots.filter((s) => s <= now.time) : []
  const due = isToday ? passed.at(-1) ?? null : null
  const next = isToday ? slots.find((s) => s > now.time) ?? null : null
  const dueList = due ? missingOf(due) : []
  const dueMissing = dueList.length

  useEffect(() => {
    if (!due || announced.current === due) return
    const first = announced.current === null
    announced.current = due
    if (first || dueMissing === 0) return
    toast.warning(`夠鐘抄溫：${due}`, { description: `尚有 ${dueMissing} 隻櫃未抄`, duration: 15_000 })
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(`夠鐘抄溫：${due}`, { body: `尚有 ${dueMissing} 隻櫃未抄`, tag: `slot-${date}-${due}` })
    }
  }, [due, dueMissing, date])

  async function enableNotify() {
    if (typeof Notification === 'undefined') {
      toast.error('呢個瀏覽器唔支援通知')
      return
    }
    const result = await Notification.requestPermission()
    setNotifyOn(result === 'granted')
    if (result !== 'granted') toast.error('通知未開啟，請喺瀏覽器設定允許通知')
  }

  function runConfirm(slot: string) {
    startTransition(async () => {
      const res = await confirmSlotNormal(yard, date, slot)
      if (res.error) toast.error(res.error)
      else {
        toast.success(res.ok)
        router.refresh()
      }
      setTarget(null)
    })
  }

  if (!now) return null

  if (date > now.date) {
    const [, m, d] = date.split('-')
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 text-sm">
        <p className="text-muted-foreground">
          呢張係 <span className="font-mono font-semibold text-foreground">{`${d}/${m}`}</span> 嘅雪櫃表，未到日子。
          {slots[0] && (
            <>
              {' '}到 <span className="font-mono font-semibold text-foreground">{slots[0]}</span> 先會出「全部正常」掣。
            </>
          )}
        </p>
        <NotifyButton on={notifyOn} onEnable={enableNotify} />
      </div>
    )
  }

  if (passed.length === 0) {
    if (!isToday || !next) return null
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>
          下一次抄溫 <span className="font-mono font-semibold text-foreground">{next}</span>
        </span>
        <NotifyButton on={notifyOn} onEnable={enableNotify} />
      </div>
    )
  }

  const outstanding = passed.filter((s) => missingOf(s).length > 0)
  const targetList = target ? missingOf(target) : []
  const calm = outstanding.length === 0

  if (calm) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm" aria-label="抄溫提示">
        <span className="text-muted-foreground">
          {due ? (
            <>
              <span className="font-mono font-semibold text-foreground">{due}</span> 已抄齊
            </>
          ) : (
            '所有時段已過'
          )}
          {next ? (
            <>
              {' '}
              · 下一次 <span className="font-mono font-semibold text-foreground">{next}</span>
            </>
          ) : null}
        </span>
        {isToday && <NotifyButton on={notifyOn} onEnable={enableNotify} />}
        {due && (
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link href={`/${yard}/readings/${date}/${slotToParam(due)}`} />}
          >
            <ListOrdered className="size-4" aria-hidden="true" />
            巡抄
          </Button>
        )}
      </div>
    )
  }

  return (
    <section
      aria-label="抄溫提示"
      className={cn(
        'flex flex-col gap-3 rounded-lg border px-4 py-3 md:flex-row md:items-center md:justify-between',
        due && dueMissing > 0 ? 'border-accent bg-accent/10' : 'bg-card',
      )}
    >
      <div className="flex flex-col gap-1 text-sm" aria-live="polite">
        {due && dueMissing > 0 ? (
          <p className="flex items-center gap-2 font-semibold">
            <BellRing className="size-4" aria-hidden="true" />
            夠鐘抄溫：<span className="font-mono">{due}</span>，尚有 {dueMissing} 隻櫃未抄
          </p>
        ) : null}
        {due && dueMissing > 0 ? null : (
          <p className="font-semibold">{due ? `${due} 已抄齊` : '所有時段已過'}</p>
        )}
        <p className="text-muted-foreground">
          {next ? (
            <>
              下一次：<span className="font-mono">{next}</span>
            </>
          ) : (
            '今日冇下一個時段'
          )}
          {outstanding.length > 0 && (due ? outstanding.some((s) => s !== due) : true) && (
            <> ・之前未抄：{outstanding.filter((s) => s !== due).join('、')}</>
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isToday && <NotifyButton on={notifyOn} onEnable={enableNotify} />}
        {due && (
          <Button
            size="sm"
            variant={dueMissing > 0 ? 'default' : 'outline'}
            nativeButton={false}
            render={<Link href={`/${yard}/readings/${date}/${slotToParam(due)}`} />}
          >
            <ListOrdered className="size-4" aria-hidden="true" />
            {due} 巡抄
          </Button>
        )}
        {editable &&
          outstanding.map((s) => (
            <Button key={s} size="sm" variant="outline" onClick={() => setTarget(s)}>
              <CheckCheck className="size-4" aria-hidden="true" />
              {s} 全部正常
            </Button>
          ))}
      </div>

      <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>確認 {target} 全部正常？</DialogTitle>
            <DialogDescription>
              {target ? `${targetList.length} 隻未抄嘅櫃會按 Set Point 填入自動數據。` : ''}
              未到時段、入場前同離場後保持空白。已經抄咗嘅櫃唔會改。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button disabled={pending} onClick={() => target && runConfirm(target)}>
              {pending ? '填入中…' : '確認並填入自動數據'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function NotifyButton({ on, onEnable }: { on: boolean; onEnable: () => void }) {
  if (on) {
    return (
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        <Bell className="size-3" aria-hidden="true" />
        通知已開
      </span>
    )
  }
  return (
    <Button size="sm" variant="ghost" onClick={onEnable}>
      <Bell className="size-4" aria-hidden="true" />
      開啟夠鐘通知
    </Button>
  )
}
