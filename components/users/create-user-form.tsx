'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createUser, type UserFormState } from '@/app/(app)/settings/users/actions'
import { UserFields, type YardOption } from '@/components/users/user-fields'

export function CreateUserForm({ yards }: { yards: YardOption[] }) {
  const [state, action, pending] = useActionState<UserFormState, FormData>(createUser, {})
  const [formKey, setFormKey] = useState(0)
  const lastOk = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (state.ok && state.ok !== lastOk.current) {
      lastOk.current = state.ok
      toast.success(state.ok)
      setFormKey((k) => k + 1)
    }
  }, [state.ok])

  useEffect(() => {
    if (state.error) toast.error(state.error)
  }, [state])

  return (
    <form
      key={formKey}
      action={action}
      className="flex flex-col gap-4 rounded-lg border bg-card p-5"
      noValidate
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-email">電郵</Label>
          <Input id="new-email" name="email" type="email" required autoComplete="off" className="h-10" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="new-password">初始密碼（最少 8 個字元）</Label>
          <Input
            id="new-password"
            name="password"
            type="password"
            required
            autoComplete="new-password"
            className="h-10"
          />
        </div>
      </div>
      <UserFields idPrefix="new" yards={yards} />
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? '建立中…' : '建立用戶'}
        </Button>
      </div>
    </form>
  )
}
