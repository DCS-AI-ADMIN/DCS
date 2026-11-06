import { ModulePlaceholder } from '@/components/shell/module-placeholder'
import { requireUser } from '@/lib/auth'
import { getYardOrNotFound } from '@/lib/yard'

export default async function TransfersPage({ params }: { params: Promise<{ yard: string }> }) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  return (
    <ModulePlaceholder
      title="過貨表"
      phase="Phase 5"
      yard={yard}
      role={role}
      description="4 步問答建立過貨、重櫃對吉櫃配對、打凍設定同後補 Set Point。每張過貨表只包含 1 日。"
    />
  )
}
