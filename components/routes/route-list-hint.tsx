'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PublishButton } from '@/components/routes/publish-button'

const STORAGE_KEY = 'routes-list-hint-dismissed'

export function RouteListHint({
  yard,
  date,
  status,
  locked,
}: {
  yard: string
  date: string
  status: 'draft' | 'published'
  locked: boolean
}) {
  const [showHint, setShowHint] = useState(false)

  useEffect(() => {
    try {
      setShowHint(sessionStorage.getItem(STORAGE_KEY) !== '1')
    } catch {
      setShowHint(true)
    }
  }, [])

  const dismiss = () => {
    try {
      sessionStorage.setItem(STORAGE_KEY, '1')
    } catch {
      /* ignore */
    }
    setShowHint(false)
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
      {showHint ? (
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <p className="flex-1 text-sm leading-relaxed text-muted-foreground">
            {locked
              ? '列表已鎖定。經視覺圖或抄溫度移位會照樣同步到列表。'
              : '列表可以修改。改好之後按「鎖定路線圖」。'}
          </p>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label="關閉提示"
            onClick={dismiss}
            className="shrink-0"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <span className="text-sm text-muted-foreground">{locked ? '已鎖定' : '修改中'}</span>
      )}
      <PublishButton yard={yard} date={date} status={status} />
    </div>
  )
}
