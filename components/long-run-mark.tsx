import { Zap } from 'lucide-react'
import { cn } from '@/lib/utils'

export function LongRunMark({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-sm bg-info/12 font-sans font-semibold text-info',
        compact ? 'px-0.5 text-[10px] leading-4' : 'px-1 text-xs leading-5',
        className,
      )}
    >
      <Zap className={cn('fill-current', compact ? 'size-2.5' : 'size-3')} aria-hidden="true" />
      長打
    </span>
  )
}
