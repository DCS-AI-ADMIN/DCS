import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ClosingChecklist } from '@/components/closing/closing-checklist'
import { CustomerPreviewList } from '@/components/closing/customer-preview'
import { FinalizeButton, ReopenButton } from '@/components/closing/closing-buttons'
import { FuelPreview } from '@/components/closing/fuel-preview'
import { DateBar } from '@/components/fridge/date-bar'
import { canWrite, requireUser } from '@/lib/auth'
import { loadClosing } from '@/lib/closing'
import { canReopenDate, ISO_DATE_RE, fmtDate } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadFuelOverview } from '@/lib/fuel'
import { previewClosingEmailPlan } from '@/lib/mail/dispatch'
import { isMailConfigured } from '@/lib/mail/send'
import { getOperators } from '@/lib/operators'
import { getYardOrNotFound, yardHasModule } from '@/lib/yard'
import { hkNowAsOf } from '@/lib/customer-sheet-asof'

export const metadata = { title: '埋數｜港龍貨櫃' }
export const maxDuration = 300

export default async function ClosingPage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const session = await requireUser()
  const { role } = session
  const yard = await getYardOrNotFound(params)
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const writer = canWrite(role)
  const showFuel = yardHasModule(yard, 'fuel')

  const [data, fuel, operators, mailItems, mailReady] = await Promise.all([
    loadClosing(yard.code, date, writer),
    showFuel ? loadFuelOverview(yard.code, date) : Promise.resolve(null),
    getOperators(),
    writer ? previewClosingEmailPlan(yard.code, date) : Promise.resolve([]),
    writer ? isMailConfigured(session.user.id) : Promise.resolve(false),
  ])
  const closed = data.sheet?.status === 'closed'
  const canFinalize = writer && !closed && !!data.check && data.check.blockers.length === 0

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            埋數
            {closed && <Badge variant="secondary">已埋數</Badge>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="closing" />
          <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/fridge?date=${date}`} />}>
            返雪櫃表
          </Button>
          {showFuel && (
            <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/fuel?date=${date}`} />}>
              返油表
            </Button>
          )}
        </div>
      </header>

      {!data.sheet ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">
          {fmtDate(date)} 未開日，冇嘢要埋數。
        </p>
      ) : (
        <>
          {!closed && writer && (
            <section aria-labelledby="check-heading" className="flex flex-col gap-4 rounded-md border bg-card p-5">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-col gap-1">
                  <h2 id="check-heading" className="text-lg font-semibold">
                    埋數前檢查
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    撳一次埋數，揀使用者同要寄嘅電郵，確認後雪櫃表同油表一併鎖定，並開下一日。未埋數唔可以開下一日。
                  </p>
                </div>
                <FinalizeButton
                  yard={yard.code}
                  date={date}
                  disabled={!canFinalize}
                  includeFuel={showFuel}
                  customers={data.customers.map((c) => ({ id: c.id, name: c.name }))}
                  operators={operators}
                  operatorId={data.sheet.operator_id}
                  operatorName={data.sheet.operator_name}
                  mailItems={mailItems}
                />
              </div>
              {data.checkError ? (
                <p role="alert" className="text-sm text-destructive">
                  {data.checkError}
                </p>
              ) : (
                data.check && <ClosingChecklist check={data.check} yard={yard.code} date={date} />
              )}
            </section>
          )}

          {closed && (
            <div className="flex flex-col gap-3 rounded-md border bg-card p-5 md:flex-row md:items-center md:justify-between">
              <p className="text-sm text-muted-foreground">
                呢日已經埋數，雪櫃表、客戶雪櫃表同油表已鎖定。員工可喺最近 7 日內重開修改。
              </p>
              {writer && canReopenDate(date) && <ReopenButton yard={yard.code} date={date} />}
            </div>
          )}

          <section aria-labelledby="customer-heading" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="customer-heading" className="text-lg font-semibold">
                客戶雪櫃表預覽
              </h2>
              <Legend />
            </div>
            {data.customers.length === 0 ? (
              <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">呢日冇在場雪櫃。</p>
            ) : (
              <CustomerPreviewList
                yard={yard.code}
                date={date}
                customers={data.customers}
                slots={data.slots}
                asOf={closed ? null : hkNowAsOf()}
                closed={closed}
                canSend={writer && mailReady}
                canFill={writer}
                missingReadings={data.check?.missing_readings ?? []}
              />
            )}
          </section>

          {showFuel && fuel && (
            <section aria-labelledby="fuel-heading" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="fuel-heading" className="text-lg font-semibold">
                  油表內容概覽
                </h2>
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<Link href={`/${yard.code}/fuel?date=${date}`} />}
                >
                  開油表
                </Button>
              </div>
              <FuelPreview logs={fuel.logs} balance={fuel.balance} />
            </section>
          )}
        </>
      )}
    </div>
  )
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="圖例">
      <li className="flex items-center gap-1.5">
        <span className="font-mono font-semibold text-foreground">-18.0</span>實際
      </li>
      <li className="flex items-center gap-1.5">
        <span className="rounded-sm bg-accent px-1 font-mono text-accent-foreground">-18.0</span>補上
      </li>
      <li className="flex items-center gap-1.5">
        <span className="rounded-sm bg-destructive/15 px-1 font-mono text-destructive">？</span>冇數據
      </li>
    </ul>
  )
}
