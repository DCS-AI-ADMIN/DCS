'use client'

import { useActionState } from 'react'
import { addBay, type BayFormState } from '@/app/(app)/settings/bays/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function AddBayForm({ yardCode, bayCodes }: { yardCode: string; bayCodes: string[] }) {
  const [state, action, pending] = useActionState<BayFormState, FormData>(addBay, {})
  const id = `add-${yardCode}`

  return (
    <form
      key={state.savedAt ?? 0}
      action={action}
      className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed p-3 text-sm"
    >
      <input type="hidden" name="yard" value={yardCode} />
      <Field id={`${id}-code`} label="新底號">
        <Input
          id={`${id}-code`}
          name="code"
          required
          maxLength={6}
          pattern="[A-Za-z0-9\-]{1,6}"
          autoComplete="off"
          placeholder="例如 C1"
          className="w-24 font-mono uppercase"
        />
      </Field>
      <Field id={`${id}-rows`} label="行數">
        <Input id={`${id}-rows`} name="row_count" type="number" inputMode="numeric" min={1} max={30} defaultValue={6} required className="w-20 font-mono" />
      </Field>
      <Field id={`${id}-tier`} label="最高樓數">
        <Input id={`${id}-tier`} name="max_tier" type="number" inputMode="numeric" min={1} max={9} defaultValue={5} required className="w-20 font-mono" />
      </Field>
      <Field id={`${id}-first`} label="第 1 行樓數">
        <Input id={`${id}-first`} name="first_row_max_tier" type="number" inputMode="numeric" min={1} max={9} defaultValue={5} required className="w-20 font-mono" />
      </Field>
      <Field id={`${id}-after`} label="放喺邊個底之後">
        <select
          id={`${id}-after`}
          name="after"
          defaultValue=""
          className="h-8 rounded-md border border-input bg-background px-2 text-sm"
        >
          <option value="">最尾</option>
          {bayCodes.map((code) => (
            <option key={code} value={code}>
              {code} 之後
            </option>
          ))}
        </select>
      </Field>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? '加入中…' : '新增底位'}
      </Button>
      <p aria-live="polite" className="basis-full text-xs empty:hidden">
        {state.error ? (
          <span className="text-destructive">{state.error}</span>
        ) : state.ok ? (
          <span className="text-muted-foreground">{state.ok}</span>
        ) : null}
      </p>
    </form>
  )
}

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  )
}
