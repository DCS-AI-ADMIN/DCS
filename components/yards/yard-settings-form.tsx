'use client'

import { useActionState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { saveYard, type YardSettingsState } from '@/app/(app)/settings/yards/actions'
import { yardHasModule, type YardModule } from '@/lib/yard-modules'

const MODULE_OPTIONS: { key: YardModule; label: string }[] = [
  { key: 'fridge', label: '雪櫃表' },
  { key: 'route_map', label: '路線圖' },
  { key: 'transfer', label: '過貨' },
  { key: 'fuel', label: '油表' },
]

export type YardProfile = {
  code: string
  name: string
  address: string
  email: string
  contactEmail: string
  tel: string | null
  fax: string | null
  modules: string[]
}

export function YardSettingsForm({ yard }: { yard: YardProfile }) {
  const [state, action, pending] = useActionState<YardSettingsState, FormData>(saveYard, {})
  const handled = useRef<YardSettingsState | null>(null)
  const p = `y-${yard.code}`

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) toast.success(state.ok)
  }, [state])

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="code" value={yard.code} />

      <div className="grid gap-4 md:grid-cols-2">
        <Field id={`${p}-name`} label="場地名稱" required>
          <Input id={`${p}-name`} name="name" defaultValue={yard.name} required className="h-10" />
        </Field>
        <Field
          id={`${p}-contact`}
          label="場地電郵"
          required
          hint="顯示喺客戶雪櫃表同過貨表，亦係寄出電郵嘅回覆地址。只填一個。"
        >
          <Input
            id={`${p}-contact`}
            name="contact_email"
            type="email"
            defaultValue={yard.contactEmail}
            required
            className="h-10"
          />
        </Field>
        <div className="md:col-span-2">
        <Field
          id={`${p}-email`}
          label="內部寄件電郵"
          required
          hint="只收取雪櫃表同油表。可填多個，用逗號或分號分隔。"
        >
          <Input
            id={`${p}-email`}
            name="email"
            type="text"
            inputMode="email"
            autoComplete="off"
            defaultValue={yard.email}
            required
            className="h-10"
          />
        </Field>
        </div>
        <div className="md:col-span-2">
          <Field id={`${p}-address`} label="地址（PDF 抬頭）" required>
            <Input id={`${p}-address`} name="address" defaultValue={yard.address} required className="h-10" />
          </Field>
        </div>
        <Field id={`${p}-tel`} label="電話">
          <Input id={`${p}-tel`} name="tel" type="tel" defaultValue={yard.tel ?? ''} className="h-10" />
        </Field>
        <Field id={`${p}-fax`} label="傳真">
          <Input id={`${p}-fax`} name="fax" defaultValue={yard.fax ?? ''} className="h-10" />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="text-sm font-medium">模組開關</legend>
        <div className="flex flex-wrap gap-x-8 gap-y-3">
          {MODULE_OPTIONS.map((m) => (
            <div key={m.key} className="flex items-center gap-3">
              <Switch
                id={`${p}-mod-${m.key}`}
                name={`module_${m.key}`}
                defaultChecked={yardHasModule(yard, m.key)}
              />
              <Label htmlFor={`${p}-mod-${m.key}`} className="font-normal">
                {m.label}
              </Label>
            </div>
          ))}
        </div>
      </fieldset>

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? '儲存中…' : '儲存'}
      </Button>
    </form>
  )
}

function Field({
  id,
  label,
  required,
  hint,
  children,
}: {
  id: string
  label: string
  required?: boolean
  hint?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive">*</span>}
      </Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
