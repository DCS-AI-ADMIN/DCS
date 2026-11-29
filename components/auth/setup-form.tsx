'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { bootstrapAdmin, type SetupState } from '@/app/setup/actions'

export function SetupForm() {
  const [state, action, pending] = useActionState<SetupState, FormData>(bootstrapAdmin, {})

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <Field label="顯示名稱" name="display_name" defaultValue={state.displayName} autoComplete="name" />
      <Field label="用戶名稱（登入用）" name="username" defaultValue={state.username} autoComplete="username" />
      <Field
        label="電郵（可選）"
        name="email"
        type="email"
        defaultValue={state.email}
        autoComplete="email"
        required={false}
      />
      <Field label="密碼（最少 8 個字元）" name="password" type="password" autoComplete="new-password" />
      <Field label="再輸入密碼" name="confirm" type="password" autoComplete="new-password" />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" size="lg" className="h-10" disabled={pending}>
        {pending ? '建立中…' : '建立管理員'}
      </Button>
    </form>
  )
}

function Field({
  label,
  name,
  type = 'text',
  defaultValue,
  autoComplete,
  required = true,
}: {
  label: string
  name: string
  type?: string
  defaultValue?: string
  autoComplete?: string
  required?: boolean
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        autoComplete={autoComplete}
        className="h-10"
      />
    </div>
  )
}
