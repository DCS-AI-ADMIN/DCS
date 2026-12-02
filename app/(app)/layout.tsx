import { cookies } from 'next/headers'
import { AppShell } from '@/components/shell/app-shell'
import { getAccessibleYards, requireUser } from '@/lib/auth'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireUser()
  const yards = await getAccessibleYards()
  const sidebarCollapsed = (await cookies()).get('sidebar_collapsed')?.value === '1'
  const defaultYard =
    yards.find((y) => y.code === session.profile.default_yard)?.code ?? yards[0]?.code ?? null

  return (
    <AppShell
      user={{
        displayName: session.profile.display_name,
        username: session.profile.username,
        role: session.role,
      }}
      yards={yards.map((y) => ({ code: y.code, name: y.name, modules: y.modules ?? [] }))}
      defaultYard={defaultYard}
      defaultCollapsed={sidebarCollapsed}
    >
      {children}
    </AppShell>
  )
}
