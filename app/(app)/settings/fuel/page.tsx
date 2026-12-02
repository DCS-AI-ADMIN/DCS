import { FuelPartyForm, FuelPartyRow } from '@/components/fuel/fuel-party-form'
import { FuelVarianceForm } from '@/components/fuel/fuel-variance-form'
import { getAccessibleYards, requireRole } from '@/lib/auth'
import { resolveConfigNumber } from '@/lib/config'
import { createClient } from '@/lib/supabase/server'
import { FUEL_PARTY_KIND_LABELS, type FuelParty, type FuelPartyKind } from '@/lib/fuel-types'

export const metadata = { title: '油表設定｜港龍貨櫃' }

type PartyRow = FuelParty & { is_active: boolean }
type YardOption = { code: string; name: string }

export default async function FuelSettingsPage() {
  await requireRole('admin')
  const [yards, supabase] = await Promise.all([getAccessibleYards(), createClient()])
  const yardOptions: YardOption[] = yards.map((y) => ({ code: y.code, name: y.name }))

  const [{ data: parties }, variancePairs] = await Promise.all([
    supabase
      .from('fuel_parties')
      .select('id, kind, name, is_default, is_active, yard_codes')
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

  const list = (parties ?? []).map((p) => ({
    ...p,
    yard_codes: p.yard_codes?.length ? p.yard_codes : yardOptions.map((y) => y.code),
  }))
  const suppliers = list.filter((p) => p.kind === 'supplier')
  const companies = list.filter((p) => p.kind === 'equipment_company')
  const equipment = list.filter((p) => p.kind === 'equipment')
  const refillTargets = list.filter((p) => p.kind === 'refill_target')

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">油表設定</h1>
        <p className="text-sm text-muted-foreground">
          供應商、用油公司、設備、入油設備同各場順差目標。設備／入油設備可指定葵涌／青衣／兩個場；只有「大油缸」入油會改大油缸結餘。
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

      <PartySection
        id="suppliers"
        kind="supplier"
        title={`供應商（${suppliers.length}）`}
        parties={suppliers}
        yards={yardOptions}
      />
      <PartySection
        id="companies"
        kind="equipment_company"
        title={`用油公司（${companies.length}）`}
        parties={companies}
        yards={yardOptions}
      />
      <PartySection
        id="equipment"
        kind="equipment"
        title={`設備（${equipment.length}）`}
        parties={equipment}
        yards={yardOptions}
      />
      <PartySection
        id="refill-targets"
        kind="refill_target"
        title={`入油設備（${refillTargets.length}）`}
        parties={refillTargets}
        yards={yardOptions}
      />
    </div>
  )
}

function PartySection({
  id,
  kind,
  title,
  parties,
  yards,
}: {
  id: string
  kind: FuelPartyKind
  title: string
  parties: PartyRow[]
  yards: YardOption[]
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-base font-bold">
        {title}
      </h2>
      <div className="rounded-lg border bg-card p-4">
        <h3 className="mb-3 text-sm font-medium text-muted-foreground">新增{FUEL_PARTY_KIND_LABELS[kind]}</h3>
        <FuelPartyForm defaultKind={kind} yards={yards} />
      </div>
      {parties.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">未有主檔。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {parties.map((p) => (
            <li key={p.id}>
              <FuelPartyRow party={p} yards={yards} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
