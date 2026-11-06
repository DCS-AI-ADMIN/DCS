'use client'

import { useState } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export type YardOption = { code: string; name: string }
type Role = 'admin' | 'staff' | 'readonly'

const ROLE_OPTIONS: { value: Role; label: string; hint: string }[] = [
  { value: 'admin', label: '管理員', hint: '全部場、全部設定' },
  { value: 'staff', label: '員工', hint: '分配場可輸入' },
  { value: 'readonly', label: '只讀', hint: '分配場只可睇' },
]

export function UserFields({
  idPrefix,
  yards,
  initial,
}: {
  idPrefix: string
  yards: YardOption[]
  initial?: { displayName: string; role: Role; yardCodes: string[]; defaultYard: string | null }
}) {
  const [role, setRole] = useState<Role>(initial?.role ?? 'staff')
  const [selected, setSelected] = useState<string[]>(initial?.yardCodes ?? [])
  const [defaultYard, setDefaultYard] = useState<string>(initial?.defaultYard ?? '')

  const toggleYard = (code: string, on: boolean) => {
    const next = on ? [...selected, code] : selected.filter((c) => c !== code)
    setSelected(next)
    if (!next.includes(defaultYard)) setDefaultYard(next[0] ?? '')
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-name`}>顯示名稱</Label>
        <Input
          id={`${idPrefix}-name`}
          name="display_name"
          required
          defaultValue={initial?.displayName}
          className="h-10"
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">角色</legend>
        <div className="grid grid-cols-3 gap-2">
          {ROLE_OPTIONS.map((r) => (
            <label
              key={r.value}
              className="flex cursor-pointer flex-col gap-0.5 rounded-md border bg-background px-3 py-2 text-sm has-checked:border-primary has-checked:bg-primary/5"
            >
              <span className="flex items-center gap-2">
                <input
                  type="radio"
                  name="role"
                  value={r.value}
                  checked={role === r.value}
                  onChange={() => setRole(r.value)}
                  className="accent-primary"
                />
                <span className="font-medium">{r.label}</span>
              </span>
              <span className="text-xs text-muted-foreground">{r.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">
          可用場地{role === 'admin' && <span className="font-normal text-muted-foreground">（管理員自動可用全部場）</span>}
        </legend>
        <div className="flex flex-wrap gap-4">
          {yards.map((y) => {
            const id = `${idPrefix}-yard-${y.code}`
            const checked = selected.includes(y.code)
            return (
              <div key={y.code} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={(v) => toggleYard(y.code, v === true)}
                />
                {checked && <input type="hidden" name="yard_codes" value={y.code} />}
                <Label htmlFor={id} className="font-normal">
                  <span className="font-mono font-semibold">{y.code}</span> {y.name}
                </Label>
              </div>
            )
          })}
        </div>
      </fieldset>

      {selected.length > 1 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${idPrefix}-default`}>登入後預設場</Label>
          <select
            id={`${idPrefix}-default`}
            name="default_yard"
            value={defaultYard}
            onChange={(e) => setDefaultYard(e.target.value)}
            className="h-10 rounded-md border bg-background px-3 text-sm"
          >
            {selected.map((c) => (
              <option key={c} value={c}>
                {c} · {yards.find((y) => y.code === c)?.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {selected.length === 1 && <input type="hidden" name="default_yard" value={selected[0]} />}
    </>
  )
}
