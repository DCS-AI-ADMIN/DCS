'use client'

import { useActionState } from 'react'
import { saveBayDefaults, type BayFormState } from '@/app/(app)/settings/bays/actions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export type BayRow = {
  yard_code: string
  code: string
  row_count: number
  extra_rows: number
  max_tier: number
  first_row_max_tier: number
  is_temporary: boolean
}

export function BayDefaultsRow({ bay }: { bay: BayRow }) {
  const [state, action, pending] = useActionState<BayFormState, FormData>(saveBayDefaults, {})
  const id = `${bay.yard_code}-${bay.code}`

  return (
    <li>
      <form action={action} className="flex flex-wrap items-end gap-3 p-3 text-sm">
        <input type="hidden" name="yard" value={bay.yard_code} />
        <input type="hidden" name="code" value={bay.code} />
        <div className="flex w-24 flex-col gap-1">
          <span className="font-mono text-base font-semibold">{bay.code}</span>
          {bay.is_temporary && (
            <Badge variant="secondary" className="w-fit">
              臨時
            </Badge>
          )}
        </div>
        <NumberField id={`${id}-rows`} name="row_count" label="行數" defaultValue={bay.row_count} min={1} max={30} />
        <NumberField id={`${id}-tier`} name="max_tier" label="最高樓數" defaultValue={bay.max_tier} min={1} max={9} />
        <NumberField
          id={`${id}-first`}
          name="first_row_max_tier"
          label="第 1 行樓數"
          defaultValue={bay.first_row_max_tier}
          min={1}
          max={9}
        />
        {bay.extra_rows > 0 && (
          <span className="pb-2 text-xs text-muted-foreground">另加臨時行 {bay.extra_rows}</span>
        )}
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? '儲存中…' : '儲存'}
        </Button>
        <p aria-live="polite" className="basis-full text-xs empty:hidden">
          {state.error ? (
            <span className="text-destructive">{state.error}</span>
          ) : state.ok ? (
            <span className="text-muted-foreground">{state.ok}</span>
          ) : null}
        </p>
      </form>
    </li>
  )
}

function NumberField({
  id,
  name,
  label,
  defaultValue,
  min,
  max,
}: {
  id: string
  name: string
  label: string
  defaultValue: number
  min: number
  max: number
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        name={name}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        defaultValue={defaultValue}
        required
        className="w-20 font-mono"
      />
    </div>
  )
}
