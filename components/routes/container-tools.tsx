'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { NotebookPen, Zap } from 'lucide-react'
import { RemarkDialog } from '@/components/remark-dialog'
import { setLongRun } from '@/app/(app)/[yard]/fridge/actions'
import { cn } from '@/lib/utils'

export function LongRunButton({
  yard,
  date,
  logId,
  containerNo,
  on,
  size = 'md',
}: {
  yard: string
  date?: string
  logId: string
  containerNo: string
  on: boolean
  size?: 'sm' | 'md'
}) {
  const [optimistic, setOptimistic] = useOptimistic(on)
  const [pending, start] = useTransition()

  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={optimistic}
      aria-label={`${containerNo} ${optimistic ? '取消長打' : '設為長打'}`}
      onClick={() =>
        start(async () => {
          setOptimistic(!optimistic)
          const res = await setLongRun({ yard, date, logId, on: !optimistic })
          if (res.error) toast.error(res.error)
          else toast.success(`${containerNo} ${!optimistic ? '已設為長打' : '已取消長打'}`)
        })
      }
      className={cn(
        'flex shrink-0 items-center justify-center rounded-md text-info transition-colors hover:bg-info/10 disabled:opacity-60',
        size === 'sm' ? 'size-7' : 'size-9',
        !optimistic && 'opacity-70',
      )}
    >
      <Zap className={cn(size === 'sm' ? 'size-3.5' : 'size-4', optimistic && 'fill-current')} aria-hidden="true" />
    </button>
  )
}

export function RemarkButton({
  yard,
  date,
  logId,
  containerNo,
  remark,
  size = 'md',
}: {
  yard: string
  date: string
  logId: string
  containerNo: string
  remark: string
  size?: 'sm' | 'md'
}) {
  const [open, setOpen] = useState(false)
  const has = remark.trim().length > 0

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${containerNo} 備註${has ? `：${remark}` : ''}`}
        className={cn(
          'relative flex shrink-0 items-center justify-center rounded-md transition-colors hover:bg-muted',
          size === 'sm' ? 'size-7' : 'size-9',
          has ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        <NotebookPen className={size === 'sm' ? 'size-3.5' : 'size-4'} aria-hidden="true" />
        {has && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" aria-hidden="true" />}
      </button>
      <RemarkDialog
        yard={yard}
        date={date}
        logId={logId}
        containerNo={containerNo}
        remark={remark}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}
