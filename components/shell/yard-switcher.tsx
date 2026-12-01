'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { NAV_MODULE, yardHasModule } from '@/lib/yard-modules'

export function YardSwitcher({
  yards,
  activeYard,
  variant,
  compact = false,
}: {
  yards: { code: string; name: string; modules?: string[] }[]
  activeYard: string
  variant: 'sidebar' | 'header'
  compact?: boolean
}) {
  const pathname = usePathname()
  const parts = pathname.split('/')
  const inYard = yards.some((y) => y.code === parts[1])
  const segment = inYard ? parts[2] : null
  const rest = inYard && parts.length > 3 ? `/${parts.slice(3).join('/')}` : ''

  if (yards.length === 0) return null

  return (
    <div
      role="group"
      aria-label="切換場地"
      className={cn(
        'flex rounded-md p-1',
        compact && 'flex-col gap-1',
        variant === 'sidebar' ? 'bg-sidebar-accent' : 'bg-secondary',
      )}
    >
      {yards.map((y) => {
        const active = y.code === activeYard
        const mod = segment ? NAV_MODULE[segment] : null
        const allowed = !segment || !mod || yardHasModule(y, mod)
        const href = allowed && segment ? `/${y.code}/${segment}${rest}` : `/${y.code}/fridge`
        return (
          <Link
            key={y.code}
            href={href}
            aria-current={active ? 'page' : undefined}
            title={y.name}
            className={cn(
              'flex flex-1 items-center justify-center gap-2 rounded py-1.5 text-sm transition-colors',
              compact ? 'px-1' : 'px-3',
              variant === 'sidebar'
                ? active
                  ? 'bg-sidebar-primary font-semibold text-sidebar-primary-foreground'
                  : 'text-sidebar-foreground/80 hover:text-sidebar-accent-foreground'
                : active
                  ? 'bg-primary font-semibold text-primary-foreground'
                  : 'text-secondary-foreground',
            )}
          >
            <span className="font-mono">{y.code}</span>
            <span className={cn(compact ? 'sr-only' : variant === 'header' && 'sr-only sm:not-sr-only')}>
              {y.name.replace('港龍', '')}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
