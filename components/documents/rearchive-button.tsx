'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { rearchiveDayPdfs } from '@/app/(app)/[yard]/documents/actions'

export function RearchiveButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  const router = useRouter()

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      className="shrink-0"
      onClick={() =>
        start(async () => {
          const res = await rearchiveDayPdfs(yard, date)
          if (res.error) toast.error(res.error)
          else {
            toast.success(res.ok ?? '已重新封存')
            router.refresh()
          }
        })
      }
    >
      <RefreshCw className={`size-3.5 ${pending ? 'animate-spin' : ''}`} aria-hidden="true" />
      {pending ? '封存中…' : '重新封存'}
    </Button>
  )
}
