import Link from 'next/link'
import { Suspense } from 'react'
import { Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ClosedBadge } from '@/components/closing/closing-buttons'
import { BkReminder } from '@/components/fridge/bk'
import { CheckInDialog } from '@/components/fridge/check-in-dialog'
import { DateBar } from '@/components/fridge/date-bar'
import { FloatingDataButton } from '@/components/fridge/floating-data-button'
import { FridgeSheet } from '@/components/fridge/fridge-sheet'
import { FridgeSheetWithFilters } from '@/components/fridge/fridge-sheet-filters'
import { HolidayToggle } from '@/components/fridge/holiday-toggle'
import { EarlyCloseDialog } from '@/components/fridge/early-close-dialog'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { OperatorSelect } from '@/components/fridge/operator-select'
import { getOperators } from '@/lib/operators'
import { SlotReminder } from '@/components/fridge/slot-reminder'
import { canWrite, requireUser } from '@/lib/auth'
import { hkDateOf, ISO_DATE_RE, slotKey } from '@/lib/dates'
import { loadFridgeSheet, resolveDefaultDate } from '@/lib/fridge'
import { getYardOrNotFound } from '@/lib/yard'

export const metadata = { title: '內部雪櫃表｜港龍貨櫃' }

export default async function FridgePage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)

  const [data, operators] = await Promise.all([loadFridgeSheet(yard.code, date), getOperators()])
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open'
  const onSite = data.rows.filter((r) => r.exit_date !== date).length
  const exitedToday = data.rows.length - onSite
  const newToday = data.rows.filter((r) => r.isNewToday).length
  const bkToday = data.rows.filter((r) => r.bk_remind_at && hkDateOf(r.bk_remind_at) === date).length

  const readableSlots = data.slots.filter((s) => !s.forced_label).map((s) => slotKey(s.slot_time))
  const missingBySlot: Record<string, string[]> = {}
  for (const slot of readableSlots) {
    const at = new Date(`${date}T${slot}:00+08:00`).getTime()
    missingBySlot[slot] = data.rows
      .filter((r) => {
        if (r.exit_at || r.exit_date) return false
        if (new Date(r.entry_at).getTime() > at) return false
        const reading = r.readings[slot]
        const recorded = reading && (reading.value !== null || reading.status !== null || reading.confirmed)
        return !recorded
      })
      .map((r) => r.container_no)
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            內部雪櫃表
            {data.sheet?.status === 'closed' && (
              <ClosedBadge yard={yard.code} date={date} canReopen={role === 'admin'} />
            )}
            {data.sheet?.business_status === 'CLOSED' && <Badge variant="destructive">全日休息</Badge>}
            {data.sheet?.business_status === 'SHORTENED' && (
              <Badge variant="outline" className="font-mono">
                縮短營業 {data.sheet.business_start?.slice(0, 5)}–{data.sheet.business_end?.slice(0, 5)}
              </Badge>
            )}
            {data.sheet?.is_custom_schedule && <Badge variant="outline">自訂時段</Badge>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fridge" />
          {data.sheet &&
            (editable ? (
              <>
                <FloatingDataButton yard={yard.code} date={date} rows={data.rows} slots={data.slots} />
                <HolidayToggle yard={yard.code} date={date} holiday={data.sheet.is_holiday} />
                {data.sheet.business_status !== 'CLOSED' && (
                  <EarlyCloseDialog
                    yard={yard.code}
                    date={date}
                    closeAt={data.sheet.early_close_at}
                    reason={data.sheet.early_close_reason}
                  />
                )}
              </>
            ) : (
              <>
                {data.sheet.is_holiday && <Badge variant="secondary">假期</Badge>}
                {data.sheet.early_close_at && (
                  <Badge variant="destructive" className="font-mono">
                    {data.sheet.early_close_reason ?? '打風'} {data.sheet.early_close_at.slice(0, 5)} 收工
                  </Badge>
                )}
              </>
            ))}
          {data.sheet && (
            <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/closing?date=${date}`} />}>
                <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
              {data.sheet.status === 'closed' ? '客戶雪櫃表' : '埋數'}
            </Button>
          )}
          {editable && <CheckInDialog yard={yard.code} date={date} customers={data.customers} />}
        </div>
      </header>

      {!data.sheet ? (
        <OpenDayPanel yard={yard.code} date={date} lastDate={data.lastDate} canOpen={data.canOpen} canEdit={writer} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <Stat label="上日在場" value={data.sheet.opening_fridge_count} />
              <Stat label="今日入場" value={newToday} />
              <Stat label="今日離場" value={exitedToday} />
              <Stat label="今日 BK" value={bkToday} />
              <Stat label="現時在場" value={onSite} strong />
            </dl>
            <OperatorSelect
              yard={yard.code}
              date={date}
              operators={operators}
              operatorId={data.sheet.operator_id}
              operatorName={data.sheet.operator_name}
              editable={editable}
            />
          </div>
          {data.sheet.status === 'open' && (
            <SlotReminder
              yard={yard.code}
              date={date}
              slots={readableSlots}
              missingBySlot={missingBySlot}
              editable={editable}
            />
          )}
          {editable && (
            <BkReminder yard={yard.code} date={date} rows={data.rows.filter((r) => r.bk_remind_at && !r.exit_date)} />
          )}
          <Suspense
            fallback={<FridgeSheet yard={yard.code} date={date} rows={data.rows} slots={data.slots} editable={editable} />}
          >
            <FridgeSheetWithFilters
              yard={yard.code}
              date={date}
              rows={data.rows}
              slots={data.slots}
              editable={editable}
            />
          </Suspense>
          {!writer && <p className="text-sm text-muted-foreground">你嘅帳戶只可以睇。</p>}
        </>
      )}
    </div>
  )
}

function Stat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? 'font-mono text-lg font-bold tabular-nums' : 'font-mono font-semibold tabular-nums'}>{value}</dd>
    </div>
  )
}
