'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { UserRound } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { setSheetOperator } from '@/app/(app)/[yard]/fridge/actions'
import type { OperatorOption } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

export function OperatorSelect({
  yard,
  date,
  operators,
  operatorId,
  operatorName,
  editable,
}: {
  yard: string
  date: string
  operators: OperatorOption[]
  operatorId: string | null
  operatorName: string | null
  editable: boolean
}) {
  const [pending, startTransition] = useTransition()

  if (!editable) {
    return operatorName ? (
      <Badge variant="outline" className="gap-1.5">
        <UserRound className="size-3.5" aria-hidden="true" />
        {operatorName}
      </Badge>
    ) : null
  }

  const known = operatorId && operators.some((o) => o.id === operatorId)
  const items = operators.map((o) => ({ value: o.id, label: o.name }))

  function change(value: string | null) {
    if (!value || value === operatorId) return
    startTransition(async () => {
      const res = await setSheetOperator(yard, date, value)
      if (res.error) toast.error(res.error)
      else toast.success(res.ok)
    })
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={`sheet-operator-${yard}-${date}`} className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <UserRound className="size-4" aria-hidden="true" />
        使用者
      </label>
      <Select items={items} value={known ? operatorId : null} onValueChange={change} disabled={pending}>
        <SelectTrigger
          id={`sheet-operator-${yard}-${date}`}
          className={cn('min-w-32', !operatorName && 'border-destructive text-destructive')}
          aria-invalid={!operatorName}
        >
          <SelectValue placeholder={operatorName ?? (operators.length ? '揀使用者' : '未有使用者名單')} />
        </SelectTrigger>
        <SelectContent>
          {operators.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
