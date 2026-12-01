'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { saveFuelParty, type FuelSettingsState } from '@/app/(app)/settings/fuel/actions'
import type { FuelParty } from '@/lib/fuel-types'

const KIND_LABELS = {
  supplier: '供應商',
  equipment_company: '用油公司',
} as const

export function FuelPartyForm({
  party,
  defaultKind,
  onDone,
}: {
  party?: FuelParty & { is_active: boolean }
  defaultKind?: FuelParty['kind']
  onDone?: () => void
}) {
  const [state, action, pending] = useActionState<FuelSettingsState, FormData>(saveFuelParty, {})
  const handled = useRef<FuelSettingsState | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [kind, setKind] = useState<FuelParty['kind']>(party?.kind ?? defaultKind ?? 'supplier')
  const p = party ? `fp-${party.id}` : 'fp-new'

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(state.ok)
      if (!party) {
        formRef.current?.reset()
        setKind(defaultKind ?? 'supplier')
      }
      onDone?.()
    }
  }, [state, party, onDone, defaultKind])

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4" noValidate>
      {party && <input type="hidden" name="id" value={party.id} />}
      <input type="hidden" name="kind" value={kind} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${p}-kind`}>類型</Label>
          <select
            id={`${p}-kind`}
            className="h-10 rounded-md border bg-background px-3 text-sm"
            value={kind}
            onChange={(e) => setKind(e.target.value as FuelParty['kind'])}
            disabled={Boolean(party)}
          >
            {(Object.keys(KIND_LABELS) as FuelParty['kind'][]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${p}-name`}>
            名稱<span className="text-destructive">*</span>
          </Label>
          <Input id={`${p}-name`} name="name" defaultValue={party?.name} required className="h-10" />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <div className="flex items-center gap-3">
          <Switch id={`${p}-default`} name="is_default" defaultChecked={party?.is_default} />
          <Label htmlFor={`${p}-default`} className="font-normal">
            預設
          </Label>
        </div>
        {party && (
          <div className="flex items-center gap-3">
            <Switch id={`${p}-active`} name="is_active" defaultChecked={party.is_active} />
            <Label htmlFor={`${p}-active`} className="font-normal">
              啟用
            </Label>
          </div>
        )}
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? '儲存中…' : party ? '儲存' : '新增'}
        </Button>
        {onDone && party && (
          <Button type="button" variant="ghost" onClick={onDone}>
            取消
          </Button>
        )}
      </div>
    </form>
  )
}

export function FuelPartyRow({ party }: { party: FuelParty & { is_active: boolean } }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{party.name}</span>
          <span className="text-xs text-muted-foreground">{KIND_LABELS[party.kind]}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {party.is_default && (
            <span className="rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">預設</span>
          )}
          {!party.is_active && (
            <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-xs text-destructive">已停用</span>
          )}
          <Button variant="outline" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? '收起' : '編輯'}
          </Button>
        </div>
      </div>
      {open && (
        <div className="border-t p-4">
          <FuelPartyForm key={JSON.stringify(party)} party={party} onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  )
}
