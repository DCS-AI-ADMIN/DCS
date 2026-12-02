import Link from 'next/link'
import { getAccessibleYards, requireUser, ROLE_LABELS } from '@/lib/auth'
import { fmtDate } from '@/lib/dates'
import { getYardOverviewStats } from '@/lib/fridge'

export const metadata = { title: '總覽｜港龍貨櫃' }

export default async function OverviewPage() {
  const { role, profile } = await requireUser()
  const yards = await getAccessibleYards()
  const stats = await Promise.all(yards.map(async (y) => ({ code: y.code, ...(await getYardOverviewStats(y.code)) })))
  const byCode = new Map(stats.map((s) => [s.code, s]))

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">
          {profile.display_name} · {ROLE_LABELS[role]}
        </span>
        <h1 className="text-2xl font-bold">場地總覽</h1>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {yards.map((y) => {
          const s = byCode.get(y.code)
          const onSite = s?.onSiteCount ?? 0
          const sheet = s?.sheet
          const sheetLabel = !sheet
            ? '尚未開日'
            : sheet.status === 'open'
              ? `${fmtDate(sheet.business_date)} · 未埋數`
              : `${fmtDate(sheet.business_date)} · 已埋數`

          return (
            <li key={y.code}>
              <Link
                href={`/${y.code}/fridge`}
                className="flex items-center gap-4 rounded-lg border bg-card p-5 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="flex size-14 items-center justify-center rounded-md bg-sidebar font-mono text-2xl font-semibold text-sidebar-primary">
                  {y.code}
                </span>
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium">{y.name}</span>
                  <span className="text-sm text-muted-foreground">在場 {onSite} 隻</span>
                  <span className="text-sm text-muted-foreground">{sheetLabel}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
