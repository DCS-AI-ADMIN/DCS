'use client'

import { useOptimistic, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { FolderPen, Zap } from 'lucide-react'
import { RemarkDialog } from '@/components/remark-dialog'
import { setLongRun } from '@/app/(app)/[yard]/fridge/actions'
import { cn } from '@/lib/utils'

export function LongRunButton({
  yard,
  logId,
  containerNo,
  on,
}: {
  yard: string
  logId: string
  containerNo: string
  on: boolean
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
          const res = await setLongRun({ yard, logId, on: !optimistic })
          if (res.error) toast.error(res.error)
          else toast.success(`${containerNo} ${!optimistic ? '已設為長打' : '已取消長打'}`)
        })
      }
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-md transition-colors',
        optimistic ? 'bg-info text-info-foreground' : 'text-muted-foreground hover:bg-info/10 hover:text-info',
      )}
    >
      <Zap className={cn('size-4', optimistic && 'fill-current')} aria-hidden="true" />
    </button>
  )
}

export function RemarkButton({
  yard,
  date,
  logId,
  containerNo,
  remark,
}: {
  yard: string
  date: string
  logId: string
  containerNo: string
  remark: string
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
          'relative flex size-9 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-muted',
          has ? 'text-foreground' : 'text-muted-foreground',
        )}
      >
        <FolderPen className="size-4" aria-hidden="true" />
        {has && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" aria-hidden="true" />}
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
