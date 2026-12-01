import Link from 'next/link'
import { getAccessibleYards, requireUser, ROLE_LABELS } from '@/lib/auth'

export const metadata = { title: '總覽｜港龍貨櫃' }

export default async function OverviewPage() {
  const { role, profile } = await requireUser()
  const yards = await getAccessibleYards()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">
          {profile.display_name} · {ROLE_LABELS[role]}
        </span>
        <h1 className="text-2xl font-bold">場地總覽</h1>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {yards.map((y) => (
          <li key={y.code}>
            <Link
              href={`/${y.code}/fridge`}
              className="flex items-center gap-4 rounded-lg border bg-card p-5 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span className="flex size-14 items-center justify-center rounded-md bg-sidebar font-mono text-2xl font-semibold text-sidebar-primary">
                {y.code}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{y.name}</span>
                <span className="text-sm text-muted-foreground">在場櫃數同埋數狀態會喺 Phase 3 加入</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
