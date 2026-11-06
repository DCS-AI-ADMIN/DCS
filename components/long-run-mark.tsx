import { Zap } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LongRunMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 font-sans font-semibold text-info',
        compact ? 'text-[10px] leading-3' : 'text-xs leading-5',
        className,
      )}
    >
      <Zap className={cn('fill-current', compact ? 'size-2.5' : 'size-3')} aria-hidden="true" />
      長打
    </span>
  )
}
