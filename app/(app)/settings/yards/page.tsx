import { TransferExportRootForm } from '@/components/transfers/transfer-export-root-form'
import { YardSettingsForm, type YardProfile } from '@/components/yards/yard-settings-form'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: '場地資料｜港龍貨櫃' }

export default async function YardsSettingsPage() {
  await requireRole('admin')
  const supabase = await createClient()
  const { data } = await supabase
    .from('yards')
    .select('code, name, address, email, tel, fax, modules')
    .eq('is_active', true)
    .order('sort_order')
    .returns<YardProfile[]>()

  const yards = data ?? []

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">場地資料</h1>
        <p className="text-sm text-muted-foreground">
          名稱、地址、電話、傳真、內部寄件電郵同模組開關。文件庫 PDF 抬頭同寄件會用呢度嘅資料。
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
          </section>
        ))
      )}

      <section aria-labelledby="transfer-export-root" className="flex flex-col gap-3">
        <h2 id="transfer-export-root" className="text-base font-bold">
          過貨總檔匯出
        </h2>
        <div className="rounded-lg border bg-card p-4">
          <TransferExportRootForm />
        </div>
      </section>
    </div>
  )
}
