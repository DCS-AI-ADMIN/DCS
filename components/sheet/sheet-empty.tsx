import { cn } from '@/lib/utils'

/** Shared dashed empty state for daily operational sheets. */
export function SheetEmpty({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <p className={cn('rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground md:p-10', className)}>
      {children}
    </p>
  )
}
