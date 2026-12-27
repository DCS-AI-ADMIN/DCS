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
  const missing = !operatorName?.trim()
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
    <div
      className={cn(
        'flex items-center gap-2 rounded-md border border-transparent px-2 py-1',
        missing && 'blink-operator',
      )}
    >
      <label
        htmlFor={`sheet-operator-${yard}-${date}`}
        className={cn(
          'flex items-center gap-1.5 text-sm',
          missing ? 'font-semibold text-destructive' : 'text-muted-foreground',
        )}
      >
        <UserRound className="size-4" aria-hidden="true" />
        使用者
      </label>
      <Select items={items} value={known ? operatorId : null} onValueChange={change} disabled={pending}>
        <SelectTrigger
          id={`sheet-operator-${yard}-${date}`}
          className={cn(
            'min-w-32',
            missing &&
              'border-destructive bg-background font-semibold text-destructive data-placeholder:text-destructive [&_svg]:text-destructive',
          )}
          aria-invalid={missing}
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
