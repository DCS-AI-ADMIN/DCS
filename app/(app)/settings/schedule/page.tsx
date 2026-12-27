import { Badge } from '@/components/ui/badge'
import { DeleteOverrideButton } from '@/components/schedule/delete-override-button'
import { DeletePlannedHolidayButton } from '@/components/schedule/delete-planned-holiday-button'
import { OverrideForm } from '@/components/schedule/override-form'
import { PlannedHolidayForm } from '@/components/schedule/planned-holiday-form'
import { getAccessibleYards, requireRole } from '@/lib/auth'
import { addDays, hkToday } from '@/lib/dates'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: '假期時段｜港龍貨櫃' }

type Override = {
  yard_code: string
  override_date: string
  business_status: 'NORMAL' | 'SHORTENED' | 'CLOSED'
  business_start: string | null
  business_end: string | null
  is_custom_temp_schedule: boolean
  custom_temp_slots: string[]
  note: string | null
}

type PlannedHoliday = {
  yard_code: string
  holiday_date: string
}

const STATUS_LABEL = { NORMAL: '正常營業', SHORTENED: '縮短營業', CLOSED: '全日休息' } as const
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '')

export default async function SchedulePage() {
  await requireRole('admin')
  const today = hkToday()
  const [yards, supabase] = await Promise.all([getAccessibleYards(), createClient()])
  await supabase.rpc('purge_past_planned_holidays')
  const [{ data }, holidayQuery] = await Promise.all([
    supabase
      .from('schedule_overrides')
      .select('yard_code, override_date, business_status, business_start, business_end, is_custom_temp_schedule, custom_temp_slots, note')
      .gte('override_date', addDays(today, -7))
      .order('override_date')
      .order('yard_code')
      .returns<Override[]>(),
    supabase
      .from('planned_holidays')
      .select('yard_code, holiday_date')
      .gte('holiday_date', today)
      .order('holiday_date')
      .order('yard_code')
      .returns<PlannedHoliday[]>(),
  ])

  const overrides = data ?? []
  const holidaysReady = !holidayQuery.error
  const holidays = holidayQuery.data ?? []
  const yardName = new Map(yards.map((y) => [y.code, y.name]))

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">假期及特別營業時段</h1>
        <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
          預先輸入假期日子，開日時會自動用 08–21 假期時段。亦可為指定日子設定縮短營業、全日休息或自訂量溫時間。已開咗嘅雪櫃表會即時跟住改；已埋數嘅日子唔會郁。已有溫度紀錄嘅時段唔可以刪走。假期日子過咗會自動刪除。
        </p>
      </header>

      <section aria-labelledby="planned-holidays" className="flex flex-col gap-3">
        <h2 id="planned-holidays" className="text-base font-bold">
          預設假期日子
        </h2>
        <p className="text-sm text-muted-foreground">
          星期日以外嘅假期可以預先輸入，唔使等到開日先手動撳「設為假期」。日子數量不限。
        </p>
        {!holidaysReady ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            請先更新資料庫，先可以預先輸入假期日子。
          </p>
        ) : (
          <div className="rounded-lg border bg-card p-4">
            <PlannedHolidayForm yards={yards.map((y) => ({ code: y.code, name: y.name }))} today={today} />
          </div>
        )}
        {holidaysReady && holidays.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            未有預設假期。星期日仍然自動用假期時段。
          </p>
        ) : holidaysReady ? (
          <ul className="flex flex-col divide-y rounded-lg border bg-card">
            {holidays.map((h) => (
              <li key={`${h.yard_code}-${h.holiday_date}`} className="flex items-center gap-4 p-3 text-sm">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="font-mono font-medium">{h.holiday_date}</span>
                  <span className="text-muted-foreground">{yardName.get(h.yard_code) ?? h.yard_code}</span>
                  <Badge variant="secondary">假期 08–21</Badge>
                </div>
                <DeletePlannedHolidayButton yard={h.yard_code} date={h.holiday_date} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section aria-labelledby="new-override" className="flex flex-col gap-3">
        <h2 id="new-override" className="text-base font-bold">
          新增／修改設定
        </h2>
        <div className="rounded-lg border bg-card p-4">
          <OverrideForm yards={yards.map((y) => ({ code: y.code, name: y.name }))} today={today} />
        </div>
      </section>

      <section aria-labelledby="override-list" className="flex flex-col gap-3">
        <h2 id="override-list" className="text-base font-bold">
          已設定日子（{overrides.length}）
        </h2>
        {overrides.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            未有特別設定，全部日子照預設時段。
          </p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border bg-card">
            {overrides.map((o) => (
              <li key={`${o.yard_code}-${o.override_date}`} className="flex items-center gap-4 p-3 text-sm">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium">{o.override_date}</span>
                    <span className="text-muted-foreground">{yardName.get(o.yard_code) ?? o.yard_code}</span>
                    <Badge variant={o.business_status === 'CLOSED' ? 'destructive' : 'secondary'}>
                      {STATUS_LABEL[o.business_status]}
                    </Badge>
                    {o.business_status === 'SHORTENED' && (
                      <span className="font-mono">
                        {hhmm(o.business_start)}–{hhmm(o.business_end)}
                      </span>
                    )}
                  </div>
                  {o.is_custom_temp_schedule && (
                    <p className="font-mono text-xs text-muted-foreground">
                      量溫：{o.custom_temp_slots.map(hhmm).join('、')}
                    </p>
                  )}
                  {o.note && <p className="text-xs text-muted-foreground">{o.note}</p>}
                </div>
                <DeleteOverrideButton yard={o.yard_code} date={o.override_date} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
