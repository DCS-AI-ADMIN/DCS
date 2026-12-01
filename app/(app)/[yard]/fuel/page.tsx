import { ModulePlaceholder } from '@/components/shell/module-placeholder'
import { requireUser } from '@/lib/auth'
import { getYardOrNotFound } from '@/lib/yard'

export default async function FuelPage({ params }: { params: Promise<{ yard: string }> }) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  return (
    <ModulePlaceholder
      title="油表"
      phase="Phase 6"
      yard={yard}
      role={role}
      description="入油、用油同調整紀錄，按場計算每日結餘，順差作用喺油缸數。"
    />
  )
}
