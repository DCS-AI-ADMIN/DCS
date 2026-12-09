import { YardPdfPathsForm } from '@/components/yards/yard-pdf-paths-form'
import { YardSettingsForm, type YardProfile } from '@/components/yards/yard-settings-form'
import { requireRole } from '@/lib/auth'
import { resolveConfigString } from '@/lib/config'
import {
  emptyYardPdfExportPaths,
  PDF_EXPORT_PATH_KINDS,
  pdfExportPathKey,
  type YardPdfExportPaths,
} from '@/lib/pdf-export-paths'
import { yardContactEmail } from '@/lib/emails'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: '場地資料｜港龍貨櫃' }

async function loadYardPdfPaths(yardCode: string): Promise<YardPdfExportPaths> {
  const paths = emptyYardPdfExportPaths()
  await Promise.all(
    PDF_EXPORT_PATH_KINDS.map(async (kind) => {
      paths[kind] = await resolveConfigString(pdfExportPathKey(kind), yardCode, '')
    }),
  )
  return paths
}

export default async function YardsSettingsPage() {
  await requireRole('admin')
  const supabase = await createClient()
  const { data } = await supabase
    .from('yards')
    .select('code, name, address, email, tel, fax, modules, custom_fields')
    .eq('is_active', true)
    .order('sort_order')
    .returns<(Omit<YardProfile, 'contactEmail'> & { custom_fields: unknown })[]>()

  const yards: YardProfile[] = (data ?? []).map(({ custom_fields, ...yard }) => ({
    ...yard,
    contactEmail: yardContactEmail(custom_fields, yard.email),
  }))
  const pdfPathsByYard = Object.fromEntries(
    await Promise.all(yards.map(async (y) => [y.code, await loadYardPdfPaths(y.code)] as const)),
  ) as Record<string, YardPdfExportPaths>

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">場地資料</h1>
        <p className="text-sm text-muted-foreground">
          名稱、地址、電話、傳真、場地電郵、內部寄件電郵、模組開關，以及各場本機 PDF 路徑。場地電郵顯示喺客戶雪櫃表同過貨表。內部寄件電郵只收取雪櫃表同油表，可填多個。
        </p>
      </header>

      {yards.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">未有場地。</p>
      ) : (
        yards.map((yard) => (
          <section key={yard.code} aria-labelledby={`yard-${yard.code}`} className="flex flex-col gap-3">
            <h2 id={`yard-${yard.code}`} className="text-base font-bold">
              {yard.name}
              <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{yard.code}</span>
            </h2>
            <div className="rounded-lg border bg-card p-4">
              <YardSettingsForm yard={yard} />
            </div>
            <div className="rounded-lg border bg-card p-4">
              <h3 className="mb-3 text-sm font-medium">本機 PDF 路徑</h3>
              <YardPdfPathsForm
                yardCode={yard.code}
                yardName={yard.name}
                paths={pdfPathsByYard[yard.code] ?? emptyYardPdfExportPaths()}
              />
            </div>
          </section>
        ))
      )}
    </div>
  )
}
