import { AddBayForm } from '@/components/bays/add-bay-form'
import { BayDefaultsRow, type BayRow } from '@/components/bays/bay-defaults-row'
import { getAccessibleYards, requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: '場地底位｜港龍貨櫃' }

export default async function BaysPage() {
  await requireRole('admin')
  const [yards, supabase] = await Promise.all([getAccessibleYards(), createClient()])
  const { data } = await supabase
    .from('yard_bays')
    .select('yard_code, code, row_count, extra_rows, max_tier, first_row_max_tier, is_temporary')
    .eq('is_active', true)
    .order('yard_code')
    .order('route_order')
    .returns<BayRow[]>()

  const bays = data ?? []

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">場地底位預設值</h1>
        <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
          設定每個底嘅行數、最高樓數同第 1 行可疊幾多樓，亦可即時新增或刪除永久底位。改完之後路線圖即時跟新數；如果收細或刪除會影響今日或之後路線圖已放好嘅櫃，系統會先提你確認，確認後嗰啲櫃會移出路線圖，轉為未有櫃位。
        </p>
      </header>

      {yards.map((yard) => {
        const list = bays.filter((b) => b.yard_code === yard.code)
        return (
          <section key={yard.code} aria-labelledby={`yard-${yard.code}`} className="flex flex-col gap-3">
            <h2 id={`yard-${yard.code}`} className="text-base font-bold">
              {yard.name}（{list.length} 個底）
            </h2>
            {list.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                呢個場未有底位。
              </p>
            ) : (
              <ul className="flex flex-col divide-y rounded-lg border bg-card">
                {list.map((bay) => (
                  <BayDefaultsRow key={`${bay.yard_code}-${bay.code}`} bay={bay} />
                ))}
              </ul>
            )}
            <AddBayForm yardCode={yard.code} bayCodes={list.map((b) => b.code)} />
          </section>
        )
      })}
    </div>
  )
}
