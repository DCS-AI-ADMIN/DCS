import { Badge } from '@/components/ui/badge'
import { ROLE_LABELS, type AppRole, type Yard } from '@/lib/auth'

export function ModulePlaceholder({
  title,
  phase,
  yard,
  role,
  description,
}: {
  title: string
  phase: string
  yard?: Pick<Yard, 'code' | 'name'>
  role: AppRole
  description: string
}) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          {yard && (
            <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {yard.code} 場 · {yard.name}
            </span>
          )}
          <h1 className="text-2xl font-bold text-balance">{title}</h1>
        </div>
        <Badge variant="outline">你嘅權限：{ROLE_LABELS[role]}</Badge>
      </header>
      <div className="flex flex-col gap-2 rounded-lg border border-dashed bg-card p-8">
        <span className="font-mono text-xs text-muted-foreground">{phase}</span>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}
