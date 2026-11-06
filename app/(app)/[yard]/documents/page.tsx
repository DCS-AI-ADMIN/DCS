import { ModulePlaceholder } from '@/components/shell/module-placeholder'
import { requireUser } from '@/lib/auth'
import { getYardOrNotFound } from '@/lib/yard'

export default async function DocumentsPage({ params }: { params: Promise<{ yard: string }> }) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  return (
    <ModulePlaceholder
      title="PDF 文件庫"
      phase="Phase 8"
      yard={yard}
      role={role}
      description="內部雪櫃表、客戶雪櫃表（檔名用客戶英文簡寫）、過貨表同油表 PDF，可下載同重新生成。"
    />
  )
}
