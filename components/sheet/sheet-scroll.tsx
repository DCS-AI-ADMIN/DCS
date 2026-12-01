import { cn } from '@/lib/utils'

/** Shared scroll frame for wide operational tables. */
export function SheetScroll({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'overflow-x-auto rounded-lg border bg-card md:max-h-[calc(100svh-7.5rem)] md:overflow-auto md:overscroll-contain',
        className,
      )}
    >
      {children}
    </div>
  )
}
