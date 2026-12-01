import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateBar } from '@/components/fridge/date-bar'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { FuelSheet } from '@/components/fuel/fuel-sheet'
import { canWrite, requireUser } from '@/lib/auth'
import { addDays, hkToday, ISO_DATE_RE } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadFuelPage } from '@/lib/fuel'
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
  const data = await loadFuelPage(yard.code, date)
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open'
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
            {data.sheet?.status === 'closed' && <Badge variant="secondary">已埋數</Badge>}
          </h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            入油、用油、調整同順差；油缸結餘按日累計。要先開日先可以入數。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fuel" />
          {data.sheet && (
            <>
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
          defaultCompany={data.defaultCompany}
          defaultSupplier={data.defaultSupplier}
        />
      )}
    </div>
  )
}
