import Link from 'next/link'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ClosedBadge } from '@/components/closing/closing-buttons'
import { DateBar } from '@/components/fridge/date-bar'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { OperatorSelect } from '@/components/fridge/operator-select'
import { FuelSheet } from '@/components/fuel/fuel-sheet'
import { canWrite, requireUser } from '@/lib/auth'
import { addDays, canReopenDate, hkToday, ISO_DATE_RE } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadFuelPage } from '@/lib/fuel'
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
  const [data, operators] = await Promise.all([loadFuelPage(yard.code, date), getOperators()])
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open'
  const hasOperator = Boolean(data.sheet?.operator_name?.trim())
  const canOpen =
    !data.sheet &&
    (data.lastDate === null ? date <= addDays(hkToday(), 1) : date === addDays(data.lastDate, 1))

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
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fuel" />
          {data.sheet && (
            <>
              {data.sheet.status === 'closed' || hasOperator ? (
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<Link href={`/${yard.code}/closing?date=${date}`} />}
                >
                  <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
                  {data.sheet.status === 'closed' ? '埋數頁' : '埋數'}
                </Button>
              ) : (
                <Button variant="outline" disabled title="請先揀使用者先可以埋數">
                  <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
                  埋數
                </Button>
              )}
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
        <OpenDayPanel yard={yard.code} date={date} lastDate={data.lastDate} canOpen={canOpen} canEdit={writer} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            {editable && !hasOperator && (
              <p className="text-sm text-destructive">埋數前一定要揀使用者。</p>
            )}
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
