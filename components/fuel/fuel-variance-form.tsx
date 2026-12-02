'use client'

import { useActionState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveVarianceTargets, type FuelSettingsState } from '@/app/(app)/settings/fuel/actions'

export function FuelVarianceForm({
  yards,
}: {
  yards: { code: string; name: string; variance: number | null }[]
}) {
  const [state, action, pending] = useActionState<FuelSettingsState, FormData>(saveVarianceTargets, {})
  const handled = useRef<FuelSettingsState | null>(null)

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) toast.success(state.ok)
  }, [state])

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {yards.map((y) => (
          <div key={y.code} className="flex flex-col gap-2">
            <Label htmlFor={`variance_${y.code}`}>
              {y.name}（{y.code}）
            </Label>
            <Input
              id={`variance_${y.code}`}
              name={`variance_${y.code}`}
              type="number"
              step="any"
              inputMode="decimal"
              defaultValue={y.variance ?? ''}
              className="h-10 font-mono"
              placeholder="150"
            />
          </div>
        ))}
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? '儲存中…' : '儲存順差目標'}
      </Button>
    </form>
  )
}
