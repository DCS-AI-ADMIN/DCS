import { OperatorManager } from '@/components/operators/operator-manager'
import { requireRole } from '@/lib/auth'
import { getOperators } from '@/lib/operators'

export const metadata = { title: '使用者名單｜港龍貨櫃' }

export default async function OperatorsPage() {
  await requireRole('admin')
  const operators = await getOperators()

  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">使用者名單</h1>
        <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
          同事喺雪櫃表或油表上方揀自己個名（唔使密碼），每晚埋數前一定要揀。個名會印喺雪櫃表同油表 PDF，客戶雪櫃表唔會顯示。刪除使用者唔會影響已經記錄咗嘅日子。
        </p>
      </header>
      <OperatorManager operators={operators} />
    </div>
  )
}
