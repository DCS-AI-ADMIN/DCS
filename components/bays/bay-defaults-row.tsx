'use client'

import { useActionState, useState } from 'react'
import { removeBay, saveBayDefaults, type BayFormState } from '@/app/(app)/settings/bays/actions'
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
  const [removeState, removeAction, removing] = useActionState<BayFormState, FormData>(removeBay, {})
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)
  const [rows, setRows] = useState(String(bay.row_count))
  const [tier, setTier] = useState(String(bay.max_tier))
  const [first, setFirst] = useState(String(bay.first_row_max_tier))
  const id = `${bay.yard_code}-${bay.code}`

  const saveConfirm =
    state.confirm && state.confirm.key === `${rows}-${tier}-${first}` && state.confirm.at !== dismissedAt
      ? state.confirm
      : null
  const removeConfirm = removeState.confirm && removeState.confirm.at !== dismissedAt ? removeState.confirm : null

  return (
    <li className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-end gap-3">
        <form action={action} className="flex flex-wrap items-end gap-3">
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
          <NumberField id={`${id}-rows`} name="row_count" label="行數" value={rows} onChange={setRows} min={1} max={30} />
          <NumberField id={`${id}-tier`} name="max_tier" label="最高樓數" value={tier} onChange={setTier} min={1} max={9} />
          <NumberField
            id={`${id}-first`}
            name="first_row_max_tier"
            label="第 1 行樓數"
            value={first}
            onChange={setFirst}
            min={1}
            max={9}
          />
          {bay.extra_rows > 0 && (
            <span className="pb-2 text-xs text-muted-foreground">另加臨時行 {bay.extra_rows}</span>
          )}
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? '儲存中…' : '儲存'}
          </Button>
          {saveConfirm && (
            <div
              role="alert"
              className="flex basis-full flex-wrap items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-xs"
            >
              <span className="text-destructive">
                收細後今日及之後路線圖有 {saveConfirm.count} 隻櫃會被移走，轉為未有櫃位。
              </span>
              <Button type="submit" name="confirm" value="1" size="sm" variant="destructive" disabled={pending}>
                確定收細
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDismissedAt(saveConfirm.at)}>
                取消
              </Button>
            </div>
          )}
        </form>

        <form action={removeAction} className="ml-auto flex flex-wrap items-center gap-2">
          <input type="hidden" name="yard" value={bay.yard_code} />
          <input type="hidden" name="code" value={bay.code} />
          {removeConfirm ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-destructive">
                刪除 {bay.code}？
                {removeConfirm.count > 0 ? `今日及之後路線圖有 ${removeConfirm.count} 隻櫃會轉為未有櫃位。` : ''}
              </span>
              <Button type="submit" name="confirm" value="1" size="sm" variant="destructive" disabled={removing}>
                確定刪除
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setDismissedAt(removeConfirm.at)}>
                取消
              </Button>
            </div>
          ) : (
            <Button type="submit" size="sm" variant="ghost" className="text-destructive" disabled={removing}>
              {removing ? '處理中…' : '刪除'}
            </Button>
          )}
        </form>
      </div>

      <p aria-live="polite" className="text-xs empty:hidden">
        {state.error || removeState.error ? (
          <span className="text-destructive">{state.error ?? removeState.error}</span>
        ) : state.ok && !saveConfirm ? (
          <span className="text-muted-foreground">{state.ok}</span>
        ) : null}
      </p>
    </li>
  )
}

function NumberField({
  id,
  name,
  label,
  value,
  onChange,
  min,
  max,
}: {
  id: string
  name: string
  label: string
  value: string
  onChange: (value: string) => void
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
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        className="w-20 font-mono"
      />
    </div>
  )
}
