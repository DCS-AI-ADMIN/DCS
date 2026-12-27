import Link from 'next/link'
import { Suspense } from 'react'
import { Lock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ClosedBadge } from '@/components/closing/closing-buttons'
import { BkReminder } from '@/components/fridge/bk'
import { CheckInDialog } from '@/components/fridge/check-in-dialog'
import { DateBar } from '@/components/fridge/date-bar'
import { FridgeMoreMenu, FridgeStatsSummary } from '@/components/fridge/fridge-day-chrome'
import { FridgeSheet } from '@/components/fridge/fridge-sheet'
import { FridgeSheetWithFilters } from '@/components/fridge/fridge-sheet-filters'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { OperatorSelect } from '@/components/fridge/operator-select'
import { getOperators } from '@/lib/operators'
import { SlotReminder } from '@/components/fridge/slot-reminder'
import { canWrite, requireUser } from '@/lib/auth'
import { canReopenDate, hkDateOf, ISO_DATE_RE } from '@/lib/dates'
import { missingContainersBySlot } from '@/lib/fridge-eligibility'
import { earlierOpenSheetDate } from '@/lib/closing'
import { loadFridgeSheet, resolveDefaultDate } from '@/lib/fridge'
import { PreviousDayOpenNotice } from '@/components/fridge/previous-day-open-notice'
import { getYardOrNotFound } from '@/lib/yard'

export const metadata = { title: '雪櫃表｜港龍貨櫃' }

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

  const [data, operators, earlierOpen] = await Promise.all([
    loadFridgeSheet(yard.code, date),
    getOperators(),
    earlierOpenSheetDate(yard.code, date),
  ])
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open' && !earlierOpen
  const reclose = Boolean(data.sheet?.status === 'open' && data.sheet.needs_pdf_regen && writer && !earlierOpen)
  const onSite = data.rows.filter((r) => r.exit_date !== date).length
  const exitedToday = data.rows.length - onSite
  const newToday = data.rows.filter((r) => r.isNewToday).length
  const bkToday = data.rows.filter((r) => r.bk_remind_at && hkDateOf(r.bk_remind_at) === date).length

  const missingBySlot = missingContainersBySlot(data.rows, data.slots, date)
  const readableSlots = Object.keys(missingBySlot).sort()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            雪櫃表
            {data.sheet?.status === 'closed' && (
              <ClosedBadge yard={yard.code} date={date} canReopen={writer && canReopenDate(date)} />
            )}
            {reclose && (
              <Button
                size="sm"
                variant="outline"
                className="font-medium"
                nativeButton={false}
                render={<Link href={`/${yard.code}/closing?date=${date}`} />}
              >
                <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
                再埋數
              </Button>
            )}
            {data.sheet?.business_status === 'CLOSED' && <Badge variant="destructive">全日休息</Badge>}
            {data.sheet?.business_status === 'SHORTENED' && (
              <Badge variant="outline" className="font-mono">
                縮短營業 {data.sheet.business_start?.slice(0, 5)}–{data.sheet.business_end?.slice(0, 5)}
              </Badge>
            )}
            {data.sheet?.is_custom_schedule && <Badge variant="outline">自訂時段</Badge>}
            {data.sheet?.is_holiday && <Badge variant="secondary">假期</Badge>}
            {data.sheet?.early_close_at && (
              <Badge variant="destructive" className="font-mono">
                {data.sheet.early_close_reason ?? '打風'} {data.sheet.early_close_at.slice(0, 5)} 收工
              </Badge>
            )}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fridge" />
          {editable && (
            <FridgeMoreMenu
              yard={yard.code}
              date={date}
              rows={data.rows}
              slots={data.slots}
              isHoliday={Boolean(data.sheet?.is_holiday)}
              businessClosed={data.sheet?.business_status === 'CLOSED'}
              earlyCloseAt={data.sheet?.early_close_at ?? null}
              earlyCloseReason={data.sheet?.early_close_reason ?? null}
            />
          )}
          {data.sheet && !reclose && (
            <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/closing?date=${date}`} />}>
              <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
              {data.sheet.status === 'closed' ? '客戶雪櫃表' : '埋數'}
            </Button>
          )}
          {editable && <CheckInDialog yard={yard.code} date={date} customers={data.customers} />}
        </div>
      </header>

      {!data.sheet ? (
        <OpenDayPanel
          yard={yard.code}
          date={date}
          lastDate={data.lastDate}
          lastStatus={data.lastStatus}
          canOpen={data.canOpen}
          canEdit={writer}
        />
      ) : (
        <>
          {earlierOpen && <PreviousDayOpenNotice yard={yard.code} date={date} earlierDate={earlierOpen} />}
          <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
            <FridgeStatsSummary
              opening={data.sheet.opening_fridge_count}
              newToday={newToday}
              exitedToday={exitedToday}
              bkToday={bkToday}
              onSite={onSite}
            />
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
