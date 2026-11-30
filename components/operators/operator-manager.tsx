'use client'

import { useActionState, useEffect, useRef, useTransition } from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { addOperator, removeOperator, type OperatorFormState } from '@/app/(app)/settings/operators/actions'
import type { OperatorOption } from '@/lib/fridge-types'

export function OperatorManager({ operators }: { operators: OperatorOption[] }) {
  const [state, formAction, adding] = useActionState<OperatorFormState, FormData>(addOperator, {})
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.savedAt) {
      formRef.current?.reset()
      toast.success(state.ok)
    }
  }, [state.savedAt, state.ok])

  return (
    <div className="flex flex-col gap-4">
      <form ref={formRef} action={formAction} className="flex flex-col gap-2">
        <label htmlFor="operator-name" className="text-sm font-medium">
          新增使用者
        </label>
        <div className="flex gap-2">
          <Input
            id="operator-name"
            name="name"
            maxLength={30}
            required
            placeholder="例如：陳大文"
            className="max-w-xs"
            aria-describedby={state.error ? 'operator-error' : undefined}
          />
          <Button type="submit" disabled={adding}>
            <Plus className="size-4" aria-hidden="true" />
            加入
          </Button>
        </div>
        {state.error && (
          <p id="operator-error" role="alert" className="text-sm text-destructive">
            {state.error}
          </p>
        )}
      </form>

      {operators.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          未有使用者。加入之後，同事就可以喺雪櫃表揀返自己個名。
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {operators.map((o) => (
            <OperatorRow key={o.id} operator={o} />
          ))}
        </ul>
      )}
    </div>
  )
}

function OperatorRow({ operator }: { operator: OperatorOption }) {
  const [pending, startTransition] = useTransition()

  function remove() {
    if (!window.confirm(`確定刪除「${operator.name}」？已埋數嘅記錄會保留個名。`)) return
    startTransition(async () => {
      const res = await removeOperator(operator.id)
      if (res.error) toast.error(res.error)
      else toast.success(res.ok)
    })
  }

  return (
    <li className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="font-medium">{operator.name}</span>
      <Button variant="ghost" size="sm" onClick={remove} disabled={pending} aria-label={`刪除 ${operator.name}`}>
        <Trash2 className="size-4 text-destructive" aria-hidden="true" />
        刪除
      </Button>
    </li>
  )
}
