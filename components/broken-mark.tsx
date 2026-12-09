import { cn } from '@/lib/utils'

export function CrossIcon({ filled = false, className }: { filled?: boolean; className?: string }) {
  if (filled) {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          fill="currentColor"
          d="M19.07 6.34a1.25 1.25 0 0 0-1.77-1.77L12 9.88 6.7 4.57a1.25 1.25 0 0 0-1.77 1.77l5.3 5.31-5.3 5.3a1.25 1.25 0 1 0 1.77 1.77L12 13.42l5.3 5.3a1.25 1.25 0 0 0 1.77-1.77l-5.3-5.3 5.3-5.31z"
        />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  )
}

export function BrokenMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 font-sans font-semibold text-destructive',
        compact ? 'text-[10px] leading-3' : 'text-xs leading-5',
        className,
      )}
    >
      <CrossIcon filled className={cn(compact ? 'size-2.5' : 'size-3')} />
      壞櫃
    </span>
  )
}
