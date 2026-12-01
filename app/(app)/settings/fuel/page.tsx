import { FuelPartyForm, FuelPartyRow } from '@/components/fuel/fuel-party-form'
import { FuelVarianceForm } from '@/components/fuel/fuel-variance-form'
import { getAccessibleYards, requireRole } from '@/lib/auth'
import { resolveConfigNumber } from '@/lib/config'
import { createClient } from '@/lib/supabase/server'
import type { FuelParty } from '@/lib/fuel-types'

export const metadata = { title: '油表設定｜港龍貨櫃' }

type PartyRow = FuelParty & { is_active: boolean }

export default async function FuelSettingsPage() {
  await requireRole('admin')
  const [yards, supabase] = await Promise.all([getAccessibleYards(), createClient()])

  const [{ data: parties }, variancePairs] = await Promise.all([
    supabase
      .from('fuel_parties')
      .select('id, kind, name, is_default, is_active')
      .order('kind')
      .order('is_active', { ascending: false })
      .order('name')
      .returns<PartyRow[]>(),
    Promise.all(
      yards.map(async (y) => ({
        code: y.code,
        name: y.name,
        variance: await resolveConfigNumber('fuel.variance_target', y.code, null),
      })),
    ),
  ])

  const list = parties ?? []
  const suppliers = list.filter((p) => p.kind === 'supplier')
  const companies = list.filter((p) => p.kind === 'equipment_company')

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">油表設定</h1>
        <p className="text-sm text-muted-foreground">
          供應商、用油公司主檔同各場順差目標。營運油表只讀呢度嘅主檔。
        </p>
      </header>

      <section aria-labelledby="variance" className="flex flex-col gap-3">
        <h2 id="variance" className="text-base font-bold">
          各場順差目標
        </h2>
        <div className="rounded-lg border bg-card p-4">
          <FuelVarianceForm yards={variancePairs} />
        </div>
      </section>

      <section aria-labelledby="new-party" className="flex flex-col gap-3">
        <h2 id="new-party" className="text-base font-bold">
          新增主檔
        </h2>
        <div className="rounded-lg border bg-card p-4">
          <FuelPartyForm />
        </div>
      </section>

      <PartySection id="suppliers" title={`供應商（${suppliers.length}）`} parties={suppliers} />
      <PartySection id="companies" title={`用油公司（${companies.length}）`} parties={companies} />
    </div>
  )
}

function PartySection({
  id,
  title,
  parties,
}: {
  id: string
  title: string
  parties: PartyRow[]
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-base font-bold">
        {title}
      </h2>
      {parties.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">未有主檔。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {parties.map((p) => (
            <li key={p.id}>
              <FuelPartyRow party={p} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
