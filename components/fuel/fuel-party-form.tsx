'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  deleteFuelParty,
  saveFuelParty,
  type FuelSettingsState,
} from '@/app/(app)/settings/fuel/actions'
import {
  FUEL_PARTY_KIND_LABELS,
  formatYardShortName,
  type FuelParty,
  type FuelPartyKind,
} from '@/lib/fuel-types'

export type FuelPartyYardOption = { code: string; name: string }

export function FuelPartyForm({
  party,
  defaultKind,
  yards,
  onDone,
}: {
  party?: FuelParty & { is_active: boolean }
  defaultKind?: FuelPartyKind
  yards: FuelPartyYardOption[]
  onDone?: () => void
}) {
  const [state, action, pending] = useActionState<FuelSettingsState, FormData>(saveFuelParty, {})
  const handled = useRef<FuelSettingsState | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [kind, setKind] = useState<FuelPartyKind>(party?.kind ?? defaultKind ?? 'supplier')
  const [isDefault, setIsDefault] = useState(Boolean(party?.is_default))
  const [isActive, setIsActive] = useState(party ? party.is_active : true)
  const [selectedYards, setSelectedYards] = useState<string[]>(() => {
    const codes = yards.map((y) => y.code)
    if (party?.yard_codes?.length) return party.yard_codes.filter((c) => codes.includes(c))
    return codes
  })
  const p = party ? `fp-${party.id}` : `fp-new-${defaultKind ?? 'any'}`

  const toggleYard = (code: string, on: boolean) => {
    setSelectedYards((prev) => (on ? [...prev, code] : prev.filter((c) => c !== code)))
  }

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
        setSelectedYards(yards.map((y) => y.code))
      }
      onDone?.()
    }
  }, [state, party, onDone, defaultKind, yards])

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
            placeholder={
              kind === 'equipment' ? '例如 K10' : kind === 'refill_target' ? '例如 發電機1號' : undefined
            }
          />
        </div>
      </div>

      {(kind === 'equipment' || kind === 'refill_target') && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">
            場地<span className="text-destructive">*</span>
            <span className="ml-2 font-normal text-muted-foreground">可單選或兩個場都揀</span>
          </legend>
          <div className="flex flex-wrap gap-4">
            {yards.map((y) => {
              const id = `${p}-yard-${y.code}`
              const checked = selectedYards.includes(y.code)
              return (
                <div key={y.code} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    onCheckedChange={(v) => toggleYard(y.code, v === true)}
                  />
                  {checked && <input type="hidden" name="yard_codes" value={y.code} />}
                  <Label htmlFor={id} className="font-normal">
                    {formatYardShortName(y.name)}
                  </Label>
                </div>
              )
            })}
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {kind !== 'equipment' && (
          <div className="flex items-center gap-3">
            <Switch id={`${p}-default`} checked={isDefault} onCheckedChange={setIsDefault} />
            <Label htmlFor={`${p}-default`} className="font-normal">
              {kind === 'refill_target' ? '預設入油設備' : '預設'}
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

export function FuelPartyRow({
  party,
  yards,
}: {
  party: FuelParty & { is_active: boolean }
  yards: FuelPartyYardOption[]
}) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const yardLabels =
    party.kind === 'equipment' || party.kind === 'refill_target'
      ? yards
          .filter((y) => (party.yard_codes?.length ? party.yard_codes.includes(y.code) : true))
          .map((y) => formatYardShortName(y.name))
      : []

  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{party.name}</span>
          <span className="text-xs text-muted-foreground">{FUEL_PARTY_KIND_LABELS[party.kind]}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {yardLabels.map((label) => (
            <span
              key={label}
              className="rounded-md bg-secondary px-2 py-0.5 text-xs text-secondary-foreground"
            >
              {label}
            </span>
          ))}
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
          <FuelPartyForm
            key={JSON.stringify(party)}
            party={party}
            yards={yards}
            onDone={() => setOpen(false)}
          />
        </div>
      )}
    </div>
  )
}
