'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Plus, Truck } from 'lucide-react'
import { BkFields } from '@/components/fridge/bk'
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
import { checkContainerNo, checkIn } from '@/app/(app)/[yard]/fridge/actions'
import { sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import { addDays, fmtDate, hkNowRounded, hkToday } from '@/lib/dates'
import { NEW_CUSTOMER, type ActionResult, type CustomerOption } from '@/lib/fridge-types'

function shiftIsoDate(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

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
  const closeAfterSave = useRef(false)
  const [customerChoice, setCustomerChoice] = useState(customers.length === 0 ? NEW_CUSTOMER : '')
  const isManual = customerChoice === NEW_CUSTOMER
  const selectedCustomer = customers.find((c) => c.id === customerChoice)
  const poRequired = Boolean(selectedCustomer?.po_required)
  const poHint = selectedCustomer?.po_requirement?.trim()
  const [containerNo, setContainerNo] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [setPoint, setSetPoint] = useState('')
  const [po, setPo] = useState('')
  const [entryTime, setEntryTime] = useState(hkNowRounded)
  const [entryDate, setEntryDate] = useState(date)
  const [isTransfer, setIsTransfer] = useState(false)
  const [bkOn, setBkOn] = useState(false)
  const [bkDay, setBkDay] = useState('')
  const [bkTime, setBkTime] = useState('')
  const [bkTransfer, setBkTransfer] = useState(false)
  const noRef = useRef<HTMLInputElement>(null)
  const minEntryDate = shiftIsoDate(date, -7)
  const [noCheck, setNoCheck] = useState<ActionResult & { value?: string }>({})
  const checking = useRef('')

  async function validateNo(value: string) {
    const v = value.trim()
    checking.current = v
    if (!v) {
      setNoCheck({})
      return
    }
    const res = await checkContainerNo(yard, v)
    if (checking.current === v) setNoCheck({ ...res, value: v })
  }

  function resetFields() {
    setNoCheck({})
    checking.current = ''
    setContainerNo('')
    setCustomerName('')
    setSetPoint('')
    setPo('')
    setEntryTime(hkNowRounded())
    setEntryDate(date)
    setIsTransfer(false)
    setBkOn(false)
    setBkDay('')
    setBkTime('')
    setBkTransfer(false)
    setCustomerChoice(customers.length === 0 ? NEW_CUSTOMER : '')
  }

  function handleOpenChange(next: boolean) {
    if (next) {
      resetFields()
      setFormKey((k) => k + 1)
    }
    setOpen(next)
  }

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    const shouldClose = closeAfterSave.current
    closeAfterSave.current = false
    if (state.ok) {
      toast.success(state.ok)
      resetFields()
      setFormKey((k) => k + 1)
      if (shouldClose) setOpen(false)
    } else if (state.error) {
      noRef.current?.focus()
      noRef.current?.select()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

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
                ref={noRef}
                name="container_no"
                value={containerNo}
                onChange={(e) => {
                  const v = e.target.value.toUpperCase()
                  setContainerNo(v)
                  const compact = v.replace(/\s/g, '')
                  if (/^\*?[A-Z]{4}\d{7}$/.test(compact)) validateNo(compact)
                  else if (noCheck.value) setNoCheck({})
                }}
                onBlur={(e) => validateNo(e.target.value.replace(/\s/g, ''))}
                aria-invalid={Boolean(noCheck.error || state.error) || undefined}
                aria-describedby="ci-no-hint"
                required
                autoFocus
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="貨櫃號碼"
                className="h-11 font-mono text-base uppercase tracking-wider"
              />
              <p
                id="ci-no-hint"
                aria-live="polite"
                className={
                  noCheck.error ? 'text-xs text-destructive' : noCheck.ok ? 'text-xs text-success' : 'text-xs text-muted-foreground'
                }
              >
                {noCheck.error ?? noCheck.ok ?? '私人櫃喺前面加 *'}
              </p>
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
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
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
            <div className="flex flex-col gap-2">
              <Label htmlFor="ci-po">P.O（可留空，之後喺雪櫃表補）</Label>
              <Input
                id="ci-po"
                name="po"
                value={po}
                onChange={(e) => setPo(e.target.value)}
                autoComplete="off"
                maxLength={60}
                placeholder="可後補"
                className="h-11 text-base"
              />
              {(poRequired || poHint) && (
                <p className="text-xs text-muted-foreground">
                  {poHint ? `${poHint} 未有可以之後再補。` : '呢個客戶需要 P.O，未有可以之後喺雪櫃表補。'}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="ci-sp">Set Point (°C)</Label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => setSetPoint(toggleMinus)}
                    aria-label="轉換正負號"
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-base font-bold"
                  >
                    +/-
                  </button>
                  <Input
                    id="ci-sp"
                    name="set_point"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="溫度"
                    value={setPoint}
                    onChange={(e) => setSetPoint(sanitizeTemp(e.target.value))}
                    className="h-11 text-base tabular-nums"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="ci-date">入場日期</Label>
                <Input
                  id="ci-date"
                  name="entry_date"
                  type="date"
                  required
                  min={minEntryDate}
                  max={date}
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="h-11 text-base tabular-nums"
                />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={isTransfer ? undefined : 'ci-time'}>入場時間</Label>
              <div className="flex items-center gap-2">
                {isTransfer ? (
                  <span className="flex h-11 flex-1 items-center rounded-md border border-input bg-muted px-3 text-base font-semibold">
                    過貨
                  </span>
                ) : (
                  <Input
                    id="ci-time"
                    name="entry_time"
                    type="time"
                    step={300}
                    required
                    value={entryTime}
                    onChange={(e) => setEntryTime(e.target.value)}
                    className="h-11 flex-1 text-base tabular-nums"
                  />
                )}
                <Button
                  type="button"
                  variant={isTransfer ? 'default' : 'outline'}
                  aria-pressed={isTransfer}
                  onClick={() => setIsTransfer((v) => !v)}
                  className="h-11 px-4"
                >
                  過貨
                </Button>
              </div>
              {isTransfer && <input type="hidden" name="entry_label" value="過貨" />}
              <p className="text-xs text-muted-foreground">入場日期可以改返過去 7 日內，儲存後會同步更新嗰幾日嘅雪櫃表。</p>
            </div>
            <div className="flex flex-col gap-4 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Truck className="size-4 text-muted-foreground" aria-hidden="true" />
                  設定 BK
                </span>
                <Button
                  type="button"
                  variant={bkOn ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={bkOn}
                  aria-expanded={bkOn}
  aria-label={bkOn ? '收起設定 BK' : '打開設定 BK'}
  onClick={() => setBkOn((v) => !v)}
  >
  <span aria-hidden="true">{bkOn ? '收起 ↑' : '打開 ↓'}</span>
                </Button>
              </div>
              {bkDay && (
                <>
                  <input type="hidden" name="bk_on" value="1" />
                  <input type="hidden" name="bk_date" value={bkDay} />
                  <input type="hidden" name="bk_time" value={bkTime} />
                  <input type="hidden" name="bk_transfer" value={bkTransfer ? '1' : '0'} />
                </>
              )}
              {!bkOn && bkDay && (
                <p className="text-xs text-muted-foreground">
                  {`已設定：${bkDay === hkToday() ? '今日' : bkDay === addDays(hkToday(), 1) ? '明日' : fmtDate(bkDay).slice(0, 5)}${bkTransfer ? ' 過貨' : ` ${bkTime || '18:00'}`}`}
                </p>
              )}
              <div hidden={!bkOn} className="flex flex-col gap-4">
                <>
                  <BkFields
                    idPrefix="ci-bk"
                    day={bkDay}
                    time={bkTime}
                    transfer={bkTransfer}
                    onDayChange={setBkDay}
                    onTimeChange={setBkTime}
                    onTransferChange={setBkTransfer}
                  />
                  <p className="text-xs text-muted-foreground">入場後會同步到雪櫃表「設定 BK」。</p>
                </>
              </div>
            </div>
            {state.error && (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            )}
            <DialogFooter>
              <Button
                type={containerNo.trim() ? 'submit' : 'button'}
                variant="outline"
                disabled={pending || Boolean(noCheck.error)}
                onClick={() => {
                  if (containerNo.trim()) closeAfterSave.current = true
                  else setOpen(false)
                }}
              >
                {pending && closeAfterSave.current ? '保存中…' : '完成'}
              </Button>
              <Button type="submit" disabled={pending || Boolean(noCheck.error)}>
                {pending ? '入場中…' : '確認入場，繼續輸入'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
