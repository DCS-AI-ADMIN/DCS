'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { checkIn } from '@/app/(app)/[yard]/fridge/actions'
import { fmtDate, hkNowRounded } from '@/lib/dates'
import { NEW_CUSTOMER, type ActionResult, type CustomerOption } from '@/lib/fridge-types'

export function CheckInDialog({
  yard,
  date,
  customers,
}: {
  yard: string
  date: string
  customers: CustomerOption[]
}) {
  const [open, setOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [state, action, pending] = useActionState<ActionResult, FormData>(checkIn, {})
  const handled = useRef<ActionResult | null>(null)
  const [customerChoice, setCustomerChoice] = useState(customers.length === 0 ? NEW_CUSTOMER : '')
  const isManual = customerChoice === NEW_CUSTOMER
  const [entryTimeDefault, setEntryTimeDefault] = useState(hkNowRounded)

  function handleOpenChange(next: boolean) {
    if (next) {
      setEntryTimeDefault(hkNowRounded())
      setFormKey((k) => k + 1)
    }
    setOpen(next)
  }

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(state.ok)
      setEntryTimeDefault(hkNowRounded())
      setFormKey((k) => k + 1)
      setCustomerChoice(customers.length === 0 ? NEW_CUSTOMER : '')
    }
  }, [state, customers.length])

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button />}>
        <Plus className="size-4" aria-hidden="true" />
        入場
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>雪櫃入場</DialogTitle>
          <DialogDescription>{fmtDate(date)}・入完可以繼續入下一隻。</DialogDescription>
        </DialogHeader>

        {(
          <form key={formKey} action={action} className="flex flex-col gap-4" noValidate>
            <input type="hidden" name="yard" value={yard} />
            <input type="hidden" name="date" value={date} />
            <div className="flex flex-col gap-2">
              <Label htmlFor="ci-no">櫃號</Label>
              <Input
                id="ci-no"
                name="container_no"
                required
                autoFocus
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="MSCU1234565"
                className="h-11 font-mono text-base uppercase tracking-wider"
              />
              <p className="text-xs text-muted-foreground">私人櫃喺前面加 *</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="ci-cust">客戶</Label>
              <select
                id="ci-cust"
                name="customer_id"
                required
                value={customerChoice}
                onChange={(e) => setCustomerChoice(e.target.value)}
                className="h-11 rounded-md border border-input bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="" disabled>
                  請揀客戶
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value={NEW_CUSTOMER}>＋ 手動輸入（非 VIP）</option>
              </select>
              {isManual && (
                <>
                  <Label htmlFor="ci-cust-name" className="sr-only">
                    客戶名稱
                  </Label>
                  <Input
                    id="ci-cust-name"
                    name="customer_name"
                    required
                    autoFocus
                    autoComplete="off"
                    maxLength={40}
                    placeholder="輸入客戶名稱"
                    className="h-11 text-base"
                  />
                  <p className="text-xs text-muted-foreground">會自動加入客戶清單（非 VIP），管理員之後可以喺「客戶管理」修改。</p>
                </>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="ci-sp">Set Point (°C)</Label>
                <Input
                  id="ci-sp"
                  name="set_point"
                  type="number"
                  step="0.1"
                  min={-40}
                  max={40}
                  inputMode="decimal"
                  placeholder="-18"
                  className="h-11 text-base tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="ci-time">入場時間</Label>
                <Input
                  id="ci-time"
                  name="entry_time"
                  type="time"
                  step={300}
                  required
                  defaultValue={entryTimeDefault}
                  className="h-11 text-base tabular-nums"
                />
              </div>
            </div>
            {state.error && (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                完成
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? '入場中…' : '確認入場'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
