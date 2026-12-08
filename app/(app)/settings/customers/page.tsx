import { CustomerForm, type Customer } from '@/components/customers/customer-form'
import { CustomerRow } from '@/components/customers/customer-row'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: '客戶管理｜港龍貨櫃' }

export default async function CustomersPage() {
  await requireRole('admin')
  const supabase = await createClient()
  const { data } = await supabase
    .from('customers')
    .select(
      'id, name, short_code, is_vip, vip_order, print_customer_sheet, print_transfer_sheet, po_required, po_requirement, doc_title, tel, fax, emails, freeze_window_start, freeze_window_end, instant_freeze_stop, is_active',
    )
    .order('is_active', { ascending: false })
    .order('name')
    .returns<Customer[]>()

  const customers = data ?? []

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">客戶管理</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          入場時揀嘅客戶喺度設定。英文簡寫會用喺 PDF 檔名；VIP 客戶喺雪櫃表排頭。開啟「即時停凍」後，呢個客戶嘅雪櫃離場會跟實離場時間計停凍，即使已超入場時刻。生客唔再用可喺編輯入面刪除（有紀錄會改停用）。
        </p>
      </header>

      <section aria-labelledby="new-customer" className="flex flex-col gap-3">
        <h2 id="new-customer" className="text-base font-bold">
          新增客戶
        </h2>
        <div className="rounded-lg border bg-card p-4">
          <CustomerForm />
        </div>
      </section>

      <section aria-labelledby="customer-list" className="flex flex-col gap-3">
        <h2 id="customer-list" className="text-base font-bold">
          現有客戶（{customers.length}）
        </h2>
        {customers.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            未有客戶。請先新增，入場時先有得揀。
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {customers.map((c) => (
              <li key={c.id}>
                <CustomerRow customer={c} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
