import Link from 'next/link'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ClosedBadge } from '@/components/closing/closing-buttons'
import { DateBar } from '@/components/fridge/date-bar'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { OperatorSelect } from '@/components/fridge/operator-select'
import { FuelSheet } from '@/components/fuel/fuel-sheet'
import { FuelTankRemaining } from '@/components/fuel/fuel-tank-remaining'
import { canWrite, requireUser } from '@/lib/auth'
import { addDays, canReopenDate, hkToday, ISO_DATE_RE } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { earlierOpenSheetDate } from '@/lib/closing'
import { PreviousDayOpenNotice } from '@/components/fridge/previous-day-open-notice'
import { loadFuelPage } from '@/lib/fuel'
import { fuelClosingTank } from '@/lib/fuel-types'
import { getOperators } from '@/lib/operators'
import { requireYardModule } from '@/lib/yard'

export const metadata = { title: '油表｜港龍貨櫃' }

export default async function FuelPage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const { role } = await requireUser()
  const yard = await requireYardModule(params, 'fuel')
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const [data, operators, earlierOpen] = await Promise.all([
    loadFuelPage(yard.code, date),
    getOperators(),
    earlierOpenSheetDate(yard.code, date),
  ])
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open' && !earlierOpen
  const closingTank = fuelClosingTank(data.balance, data.logs)
  const canOpen =
    !data.sheet &&
    (data.lastDate === null
      ? date <= addDays(hkToday(), 1)
      : data.lastStatus === 'closed' && date === addDays(data.lastDate, 1))

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            油表
            {data.sheet?.status === 'closed' && (
              <ClosedBadge yard={yard.code} date={date} canReopen={writer && canReopenDate(date)} />
            )}
          </h1>
          {data.sheet && <FuelTankRemaining value={closingTank} />}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fuel" />
          {data.sheet && (
            <>
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/${yard.code}/closing?date=${date}`} />}
              >
                <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
                {data.sheet.status === 'closed' ? '埋數頁' : '埋數'}
              </Button>
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link href={`/${yard.code}/documents/fuel/${date}`} target="_blank" />}
              >
                PDF
              </Button>
              <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/fridge?date=${date}`} />}>
                雪櫃表
              </Button>
            </>
          )}
        </div>
      </header>

      {!data.sheet ? (
        <OpenDayPanel
          yard={yard.code}
          date={date}
          lastDate={data.lastDate}
          lastStatus={data.lastStatus}
          canOpen={canOpen}
          canEdit={writer}
        />
      ) : (
        <>
          {earlierOpen && <PreviousDayOpenNotice yard={yard.code} date={date} earlierDate={earlierOpen} />}
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <div className="ml-auto">
              <OperatorSelect
                yard={yard.code}
                date={date}
                operators={operators}
                operatorId={data.sheet.operator_id}
                operatorName={data.sheet.operator_name}
                editable={editable}
              />
            </div>
          </div>
          <FuelSheet
            yard={yard.code}
            date={date}
            canEdit={editable}
            logs={data.logs}
            balance={data.balance}
            parties={data.parties}
            varianceDefault={data.varianceDefault}
            recentEquipment={data.recentEquipment}
            recentCompanies={data.recentCompanies}
            recentSuppliers={data.recentSuppliers}
            recentRefillTargets={data.recentRefillTargets}
            defaultCompany={data.defaultCompany}
            defaultSupplier={data.defaultSupplier}
            defaultRefillTarget={data.defaultRefillTarget}
          />
          {data.sheet.status === 'closed' && (
            <p className="text-sm text-muted-foreground">
              呢日已埋數，油表已鎖定。員工可喺最近 7 日內重開；改動會連帶更新之後日子嘅油錶／油缸結餘。
            </p>
          )}
          {!writer && <p className="text-sm text-muted-foreground">你嘅帳戶只可以睇。</p>}
        </>
      )}
    </div>
  )
}
