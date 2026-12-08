'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { deleteCustomer, saveCustomer, type CustomerFormState } from '@/app/(app)/settings/customers/actions'

export type Customer = {
  id: string
  name: string
  short_code: string
  is_vip: boolean
  vip_order: number | null
  print_customer_sheet: boolean
  print_transfer_sheet: boolean
  po_required: boolean
  po_requirement: string | null
  doc_title: string | null
  tel: string | null
  fax: string | null
  emails: string[]
  freeze_window_start?: string | null
  freeze_window_end?: string | null
  instant_freeze_stop?: boolean
  is_active: boolean
}

export function CustomerForm({
  customer,
  onDone,
}: {
  customer?: Customer
  onDone?: () => void
}) {
  const [state, action, pending] = useActionState<CustomerFormState, FormData>(saveCustomer, {})
  const [deletePending, startDelete] = useTransition()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const handled = useRef<CustomerFormState | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const [isVip, setIsVip] = useState(customer?.is_vip ?? false)
  const [poRequired, setPoRequired] = useState(customer?.po_required ?? false)
  const [instantFreeze, setInstantFreeze] = useState(customer?.instant_freeze_stop ?? false)
  const p = customer ? `c-${customer.id}` : 'c-new'
  const busy = pending || deletePending

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(state.ok)
      if (!customer) {
        formRef.current?.reset()
        setIsVip(false)
        setPoRequired(false)
        setInstantFreeze(false)
      }
      onDone?.()
    }
  }, [state, customer, onDone])

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-4" noValidate>
      {customer && <input type="hidden" name="id" value={customer.id} />}

      <div className="grid gap-4 md:grid-cols-3">
        <Field id={`${p}-name`} label="客戶名稱" required>
          <Input id={`${p}-name`} name="name" defaultValue={customer?.name} required className="h-10" />
        </Field>
        <Field id={`${p}-code`} label="英文簡寫（內部用）" required>
          <Input
            id={`${p}-code`}
            name="short_code"
            defaultValue={customer?.short_code}
            required
            autoCapitalize="characters"
            className="h-10 font-mono uppercase"
            placeholder="例如 TUNGSING"
          />
        </Field>
        <Field id={`${p}-title`} label="文件抬頭 TO:（留空用客戶名稱）">
          <Input id={`${p}-title`} name="doc_title" defaultValue={customer?.doc_title ?? ''} className="h-10" />
        </Field>
        <Field id={`${p}-tel`} label="電話">
          <Input id={`${p}-tel`} name="tel" type="tel" defaultValue={customer?.tel ?? ''} className="h-10" />
        </Field>
        <Field id={`${p}-fax`} label="傳真">
          <Input id={`${p}-fax`} name="fax" type="tel" defaultValue={customer?.fax ?? ''} className="h-10" />
        </Field>
        <Field id={`${p}-emails`} label="電郵（埋數後自動寄；可用逗號分隔多個）">
          <Input
            id={`${p}-emails`}
            name="emails"
            defaultValue={customer?.emails.join(', ') ?? ''}
            className="h-10"
            inputMode="email"
          />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">指定打凍時段（留空即 24 小時打凍）</legend>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor={`${p}-fws`} className="sr-only">
            打凍開始時間
          </Label>
          <Input
            id={`${p}-fws`}
            name="freeze_window_start"
            type="time"
            step={60}
            defaultValue={customer?.freeze_window_start?.slice(0, 5) ?? ''}
            className="h-10 w-32"
          />
          <span className="text-sm text-muted-foreground">至</span>
          <Label htmlFor={`${p}-fwe`} className="sr-only">
            打凍結束時間
          </Label>
          <Input
            id={`${p}-fwe`}
            name="freeze_window_end"
            type="time"
            step={60}
            defaultValue={customer?.freeze_window_end?.slice(0, 5) ?? ''}
            className="h-10 w-32"
          />
          <span className="text-xs text-muted-foreground">其他時段雪櫃表顯示 NIL</span>
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        <Toggle
          id={`${p}-print`}
          name="print_customer_sheet"
          label="需要客戶雪櫃表（埋數後電郵）"
          defaultChecked={customer?.print_customer_sheet}
        />
        <Toggle
          id={`${p}-print-transfer`}
          name="print_transfer_sheet"
          label="過貨可電郵 PDF（埋數後電郵）"
          defaultChecked={customer?.print_transfer_sheet}
        />
        <Toggle id={`${p}-vip`} name="is_vip" label="VIP" checked={isVip} onCheckedChange={setIsVip} />
        <Toggle id={`${p}-po`} name="po_required" label="需要 P.O 欄" checked={poRequired} onCheckedChange={setPoRequired} />
        <Toggle
          id={`${p}-instant`}
          name="instant_freeze_stop"
          label="即時停凍（離場跟實時間，超時都計）"
          checked={instantFreeze}
          onCheckedChange={setInstantFreeze}
        />
        {customer && (
          <Toggle id={`${p}-active`} name="is_active" label="啟用" defaultChecked={customer.is_active} />
        )}
      </div>

      {(isVip || poRequired) && (
        <div className="grid gap-4 md:grid-cols-3">
          {isVip && (
            <Field id={`${p}-viporder`} label="VIP 次序（雪櫃表排頭）">
              <Input
                id={`${p}-viporder`}
                name="vip_order"
                type="number"
                min={1}
                max={999}
                inputMode="numeric"
                defaultValue={customer?.vip_order ?? ''}
                className="h-10"
              />
            </Field>
          )}
          {poRequired && (
            <div className="md:col-span-2">
              <Field id={`${p}-poreq`} label="P.O 要求說明">
                <Input id={`${p}-poreq`} name="po_requirement" defaultValue={customer?.po_requirement ?? ''} className="h-10" />
              </Field>
            </div>
          )}
        </div>
      )}

      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {pending ? '儲存中…' : customer ? '儲存' : '新增客戶'}
        </Button>
        {onDone && customer && (
          <Button type="button" variant="ghost" disabled={busy} onClick={onDone}>
            取消
          </Button>
        )}
        {customer && (
          <Button
            type="button"
            variant="outline"
            className="ml-auto text-destructive"
            disabled={busy}
            onClick={() => setDeleteOpen(true)}
          >
            刪除客戶
          </Button>
        )}
      </div>

      {customer && (
        <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>刪除「{customer.name}」？</DialogTitle>
              <DialogDescription>
                若未有雪櫃／客戶表紀錄會永久刪除。若已有紀錄，會改為停用，唔會再出現喺入場／過貨清單。
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={deletePending} onClick={() => setDeleteOpen(false)}>
                返回
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deletePending}
                onClick={() =>
                  startDelete(async () => {
                    const result = await deleteCustomer(customer.id)
                    if (result.error) toast.error(result.error)
                    else {
                      toast.success(result.ok)
                      setDeleteOpen(false)
                      onDone?.()
                    }
                  })
                }
              >
                {deletePending ? '處理中…' : '確定刪除'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </form>
  )
}

function Field({
  id,
  label,
  required,
  children,
}: {
  id: string
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-destructive" aria-hidden="true">*</span>}
      </Label>
      {children}
    </div>
  )
}

function Toggle({
  id,
  name,
  label,
  ...rest
}: {
  id: string
  name: string
  label: string
  defaultChecked?: boolean
  checked?: boolean
  onCheckedChange?: (v: boolean) => void
}) {
  return (
    <div className="flex items-center gap-3">
      <Switch id={id} name={name} {...rest} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}
