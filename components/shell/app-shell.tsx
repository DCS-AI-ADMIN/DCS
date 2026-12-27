'use client'

import { useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  CalendarClock,
  ChevronDown,
  Crown,
  FileText,
  Forklift,
  Fuel,
  LayoutGrid,
  MapPinned,
  PanelLeftClose,
  PanelLeftOpen,
  Route,
  Rows3,
  Settings2,
  Snowflake,
  UserRound,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { NAV_MODULE, yardHasModule } from '@/lib/yard-modules'
import { AutoCloseWatcher } from '@/components/closing/auto-close-watcher'
import { UserMenu } from '@/components/shell/user-menu'
import { YardSwitcher } from '@/components/shell/yard-switcher'

type Role = 'admin' | 'staff' | 'readonly'

const YARD_NAV = [
  { segment: 'fridge', label: '雪櫃表', icon: Snowflake },
  { segment: 'routes', label: '路線圖', icon: Route },
  { segment: 'fuel', label: '油表', icon: Fuel },
  { segment: 'transfers', label: '過貨', icon: Forklift },
  { segment: 'documents', label: '文件', icon: FileText },
] as const

const SETTINGS_NAV = [
  { href: '/settings/yards', label: '場地資料', icon: MapPinned },
  { href: '/settings/customers', label: '客戶管理', icon: Crown },
  { href: '/settings/schedule', label: '假期時段', icon: CalendarClock },
  { href: '/settings/bays', label: '場地底位', icon: Rows3 },
  { href: '/settings/fuel', label: '油表設定', icon: Fuel },
  { href: '/settings/operators', label: '使用者名單', icon: UserRound },
  { href: '/settings/users', label: '用戶管理', icon: Users },
] as const

const MOBILE_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
}

export function AppShell({
  user,
  yards,
  defaultYard,
  defaultCollapsed = false,
  children,
}: {
  user: { displayName: string; username: string | null; role: Role }
  yards: { code: string; name: string; modules: string[] }[]
  defaultYard: string | null
  defaultCollapsed?: boolean
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [collapsed, setCollapsed] = useState(defaultCollapsed)
  const settingsActive = pathname.startsWith('/settings')
  const [settingsOpen, setSettingsOpen] = useState(settingsActive)
  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    document.cookie = `sidebar_collapsed=${next ? '1' : '0'}; path=/; max-age=31536000; samesite=lax`
  }
  const firstSegment = pathname.split('/')[1] ?? ''
  const activeYard = yards.find((y) => y.code === firstSegment) ?? null
  const navYardCode = activeYard?.code ?? defaultYard
  const navYard = yards.find((y) => y.code === navYardCode) ?? null
  const activeSegment = activeYard ? pathname.split('/')[2] : null
  const yardNav = YARD_NAV.filter((item) => {
    const mod = NAV_MODULE[item.segment]
    return !mod || yardHasModule(navYard ?? { modules: [] }, mod)
  })
  const mobileCols = MOBILE_COLS[Math.min(5, Math.max(1, yardNav.length))] ?? 'grid-cols-5'
  const showSettings = settingsOpen || settingsActive

  return (
    <div className="app-shell flex h-full min-h-0 w-full flex-col overflow-hidden lg:flex-row">
      <AutoCloseWatcher />
      <aside
        className={cn(
          'hidden shrink-0 flex-col gap-6 overflow-y-auto bg-sidebar py-5 text-sidebar-foreground transition-[width] lg:flex lg:h-full',
          collapsed ? 'w-16 px-2' : 'w-60 px-3',
        )}
      >
        <div className={cn('flex items-center gap-2', collapsed ? 'flex-col' : 'justify-between px-2')}>
          <Link href="/" className="flex items-center gap-3" title="港龍貨櫃">
            <span className="flex size-8 items-center justify-center rounded-md bg-sidebar-primary font-mono text-xs font-semibold text-sidebar-primary-foreground">
              DC
            </span>
            <span className={cn('text-sm font-medium', collapsed && 'sr-only')}>港龍貨櫃</span>
          </Link>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? '展開側邊欄' : '收起側邊欄'}
            aria-expanded={!collapsed}
            title={collapsed ? '展開側邊欄' : '收起側邊欄'}
            className="flex size-8 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="size-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {navYard && (
          <div className={cn('flex flex-col gap-2', !collapsed && 'px-2')}>
            <span className={cn('text-xs text-sidebar-foreground/60', collapsed && 'sr-only')}>場地</span>
            <YardSwitcher yards={yards} activeYard={navYard.code} variant="sidebar" compact={collapsed} />
          </div>
        )}

        {navYard && (
          <nav aria-label="場地功能" className="flex flex-col gap-1">
            {yardNav.map((item) => (
              <SidebarLink
                key={item.segment}
                href={`/${navYard.code}/${item.segment}`}
                label={item.label}
                icon={item.icon}
                active={activeSegment === item.segment}
                collapsed={collapsed}
              />
            ))}
          </nav>
        )}

        <nav aria-label="系統" className="flex flex-col gap-1 border-t border-sidebar-border pt-4">
          <SidebarLink
            href="/overview"
            label="總覽"
            icon={LayoutGrid}
            active={pathname.startsWith('/overview')}
            collapsed={collapsed}
          />

          {user.role === 'admin' && (
            <div className="flex flex-col gap-1">
              {collapsed ? (
                <SidebarLink
                  href="/settings/yards"
                  label="設定"
                  icon={Settings2}
                  active={settingsActive}
                  collapsed
                />
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen((o) => !o)}
                    aria-expanded={showSettings}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                      settingsActive
                        ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                        : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
                    )}
                  >
                    <Settings2 className="size-4" aria-hidden="true" />
                    <span className="flex-1 text-left">設定</span>
                    <ChevronDown
                      className={cn('size-4 transition-transform', showSettings && 'rotate-180')}
                      aria-hidden="true"
                    />
                  </button>
                  {showSettings && (
                    <div className="ml-2 flex flex-col gap-0.5 border-l border-sidebar-border pl-2">
                      {SETTINGS_NAV.map((item) => (
                        <SidebarLink
                          key={item.href}
                          href={item.href}
                          label={item.label}
                          icon={item.icon}
                          active={pathname.startsWith(item.href)}
                          collapsed={false}
                        />
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </nav>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 lg:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-md bg-sidebar font-mono text-xs font-semibold text-sidebar-primary">
              DC
            </span>
            {navYard && <YardSwitcher yards={yards} activeYard={navYard.code} variant="header" />}
          </div>
          <span className="hidden text-sm text-muted-foreground lg:block">
            {activeYard?.name ?? '港龍貨櫃管理系統'}
          </span>
          <UserMenu user={user} />
        </header>

        <main
          className={cn(
            'min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-6 lg:px-8 lg:pb-8',
            (yardNav.length > 0 || (user.role === 'admin' && settingsActive)) && 'pb-24',
          )}
        >
          {children}
        </main>

        {user.role === 'admin' && settingsActive ? (
          <nav
            aria-label="設定"
            className="fixed inset-x-0 bottom-0 z-20 flex gap-1 overflow-x-auto border-t bg-card px-2 py-2 lg:hidden"
          >
            {SETTINGS_NAV.map((item) => {
              const active = pathname.startsWith(item.href)
              const Icon = item.icon
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-w-[4.5rem] flex-col items-center gap-1 rounded-md px-2 py-1.5 text-xs',
                    active ? 'bg-accent text-primary' : 'text-muted-foreground',
                  )}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </Link>
              )
            })}
          </nav>
        ) : (
          navYard &&
          yardNav.length > 0 && (
            <nav
              aria-label="場地功能"
              className={cn('fixed inset-x-0 bottom-0 z-20 grid border-t bg-card lg:hidden', mobileCols)}
            >
              {yardNav.map((item) => {
                const active = activeSegment === item.segment
                const Icon = item.icon
                return (
                  <Link
                    key={item.segment}
                    href={`/${navYard.code}/${item.segment}`}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex flex-col items-center gap-1 py-2.5 text-xs',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    <Icon className="size-5" aria-hidden="true" />
                    {item.label}
                  </Link>
                )
              })}
            </nav>
          )
        )}
      </div>
    </div>
  )
}

function SidebarLink({
  href,
  label,
  icon: Icon,
  active,
  collapsed,
}: {
  href: string
  label: string
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>
  active: boolean
  collapsed: boolean
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={cn(
        'flex items-center gap-3 rounded-md py-2 text-sm transition-colors',
        collapsed ? 'justify-center px-0' : 'px-3',
        active
          ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
          : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground',
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className={cn(collapsed && 'sr-only')}>{label}</span>
    </Link>
  )
}
