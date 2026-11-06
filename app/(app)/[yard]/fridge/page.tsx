import { ModulePlaceholder } from '@/components/shell/module-placeholder'
import { requireUser } from '@/lib/auth'
import { getYardOrNotFound } from '@/lib/yard'

export default async function FridgePage({ params }: { params: Promise<{ yard: string }> }) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  return (
    <ModulePlaceholder
      title="內部雪櫃表"
      phase="Phase 3"
      yard={yard}
      role={role}
      description="今日在場雪櫃、6 個抄溫時段（7:30 至 21:30）、入場同離場紀錄。排序：先舊櫃按公司名、入場日期、入場時間，今日新入場一律排最尾。"
    />
  )
}
