'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  deleteFuelParty,
  saveFuelParty,
  type FuelSettingsState,
} from '@/app/(app)/settings/fuel/actions'
import { FUEL_PARTY_KIND_LABELS, type FuelParty, type FuelPartyKind } from '@/lib/fuel-types'

export function FuelPartyForm({
  party,
  defaultKind,
  onDone,
}: {
  party?: FuelParty & { is_active: boolean }
  defaultKind?: FuelPartyKind
  onDone?: () => void
}) {
  const [state, action, pending] = useActionState<FuelSettingsState, FormData>(saveFuelParty, {})
  const handled = useRef<FuelSettingsState | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [kind, setKind] = useState<FuelPartyKind>(party?.kind ?? defaultKind ?? 'supplier')
  const [isDefault, setIsDefault] = useState(Boolean(party?.is_default))
  const [isActive, setIsActive] = useState(party ? party.is_active : true)
  const p = party ? `fp-${party.id}` : `fp-new-${defaultKind ?? 'any'}`

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.error) toast.error(state.error)
    if (state.ok) {
      toast.success(state.ok)
      if (!party) {
        formRef.current?.reset()
        setKind(defaultKind ?? 'supplier')
        setIsDefault(false)
        setIsActive(true)
      }
      onDone?.()
    }
  }, [state, party, onDone, defaultKind])

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4" noValidate>
      {party && <input type="hidden" name="id" value={party.id} />}
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="is_default" value={isDefault ? 'on' : ''} />
      {party && <input type="hidden" name="is_active" value={isActive ? 'on' : ''} />}

      <div className="grid gap-4 sm:grid-cols-2">
        {!defaultKind && !party ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${p}-kind`}>類型</Label>
            <select
              id={`${p}-kind`}
              className="h-10 rounded-md border bg-background px-3 text-sm"
              value={kind}
              onChange={(e) => setKind(e.target.value as FuelPartyKind)}
            >
              {(Object.keys(FUEL_PARTY_KIND_LABELS) as FuelPartyKind[]).map((k) => (
                <option key={k} value={k}>
                  {FUEL_PARTY_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Label>類型</Label>
            <p className="flex h-10 items-center text-sm font-medium">{FUEL_PARTY_KIND_LABELS[kind]}</p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${p}-name`}>
            名稱<span className="text-destructive">*</span>
          </Label>
          <Input
            id={`${p}-name`}
            name="name"
            defaultValue={party?.name}
            required
            className="h-10"
            placeholder={kind === 'equipment' ? '例如 K10' : undefined}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {kind !== 'equipment' && (
          <div className="flex items-center gap-3">
            <Switch id={`${p}-default`} checked={isDefault} onCheckedChange={setIsDefault} />
            <Label htmlFor={`${p}-default`} className="font-normal">
              預設
            </Label>
          </div>
        )}
        {party && (
          <div className="flex items-center gap-3">
            <Switch id={`${p}-active`} checked={isActive} onCheckedChange={setIsActive} />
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
  const [pending, start] = useTransition()

  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{party.name}</span>
          <span className="text-xs text-muted-foreground">{FUEL_PARTY_KIND_LABELS[party.kind]}</span>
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
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive"
            disabled={pending}
            onClick={() => {
              if (!confirm(`刪除「${party.name}」？刪咗油表建議清單就唔會再出現。`)) return
              start(async () => {
                const result = await deleteFuelParty(party.id)
                if (result.error) toast.error(result.error)
                else toast.success(result.ok)
              })
            }}
          >
            {pending ? '刪除中…' : '刪除'}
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
