'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { addFuelLog, deleteFuelLog, ensureFuelBalance } from '@/app/(app)/[yard]/fuel/actions'
import { SheetEmpty } from '@/components/sheet/sheet-empty'
import { focusNextField } from '@/lib/form-focus'
import {
  FUEL_ENTRY_LABELS,
  type FuelBalance,
  type FuelEntryType,
  type FuelLog,
  type FuelParty,
} from '@/lib/fuel-types'
import { cn } from '@/lib/utils'

const FUEL_FIELD = '[data-fuel-field]:not(:disabled)'

function num(v: string) {
  if (!v.trim()) return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function FuelSheet({
  yard,
  date,
  canEdit,
  logs,
  balance,
  parties,
  varianceDefault = null,
  recentEquipment = [],
  recentCompanies = [],
  recentSuppliers = [],
  defaultCompany,
  defaultSupplier,
}: {
  yard: string
  date: string
  canEdit: boolean
  logs: FuelLog[]
  balance: FuelBalance | null
  parties: FuelParty[]
  varianceDefault?: number | null
  recentEquipment?: string[]
  recentCompanies?: string[]
  recentSuppliers?: string[]
  defaultCompany: string
  defaultSupplier: string
}) {
  const [pending, start] = useTransition()
  const [deleteTarget, setDeleteTarget] = useState<FuelLog | null>(null)
  const [ensureError, setEnsureError] = useState<string | null>(null)
  const ensured = useRef(false)

  useEffect(() => {
    if (!canEdit || balance || ensured.current) return
    ensured.current = true
    start(async () => {
      const result = await ensureFuelBalance(yard, date)
      if (result.error) {
        setEnsureError(result.error)
        toast.error(result.error)
      } else {
        setEnsureError(null)
      }
    })
  }, [canEdit, balance, yard, date])

  const totals = useMemo(() => {
    const openingMeter = balance?.opening_meter ?? 0
    const openingTank = balance?.opening_tank ?? 0
    const meterDelta = logs.reduce((s, l) => s + Number(l.meter_delta), 0)
    const tankDelta = logs.reduce((s, l) => s + Number(l.tank_delta), 0)
    return {
      openingMeter,
      openingTank,
      closingMeter: balance?.closing_meter ?? openingMeter + meterDelta,
      closingTank: balance?.closing_tank ?? openingTank + tankDelta,
    }
  }, [balance, logs])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card px-3 py-2 text-sm">
        <StatCompact label="開市油錶" value={totals.openingMeter} />
        <StatCompact label="開市油缸" value={totals.openingTank} />
        <StatCompact label="結餘油錶" value={totals.closingMeter} />
        <StatCompact label="結餘油缸" value={totals.closingTank} />
      </div>

      {canEdit && !balance && (
        <div className="rounded-lg border border-dashed bg-card p-4">
          <p className="mb-3 text-sm text-muted-foreground">
            {ensureError
              ? `自動準備油缸失敗：${ensureError}`
              : pending
                ? '正在準備今日油缸…'
                : '呢日未開油缸結餘，會由上日結餘帶入（無就由 0 開始）。'}
          </p>
          {(ensureError || !pending) && (
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await ensureFuelBalance(yard, date)
                  if (result.error) {
                    setEnsureError(result.error)
                    toast.error(result.error)
                  } else {
                    setEnsureError(null)
                    toast.success(result.ok)
                  }
                })
              }
            >
              準備今日油缸
            </Button>
          )}
        </div>
      )}

      {canEdit && (
        <AddFuelForm
          yard={yard}
          date={date}
          defaultCompany={defaultCompany}
          defaultSupplier={defaultSupplier}
          varianceDefault={varianceDefault}
          recentEquipment={recentEquipment}
          recentCompanies={recentCompanies}
          recentSuppliers={recentSuppliers}
          parties={parties}
        />
      )}

      {logs.length === 0 ? (
        <SheetEmpty>未有油表紀錄。</SheetEmpty>
      ) : (
        <>
          <ul className="flex flex-col gap-3 md:hidden">
            {logs.map((log) => (
              <li key={log.fuel_log_id} className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-semibold">#{log.fuel_log_no}</span>
                  <Badge variant="outline">{FUEL_ENTRY_LABELS[log.entry_type]}</Badge>
                </div>
                <p>{displayCompany(log)}</p>
                <p className="font-mono text-xs text-muted-foreground">
                  {[log.equipment_label, log.event_time?.slice(0, 5), log.hour_meter != null ? `機鐘 ${log.hour_meter}` : null]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </p>
                <dl className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div>
                    <dt className="text-xs text-muted-foreground">油錶Δ</dt>
                    <dd>{fmtDelta(log.meter_delta)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">油缸Δ</dt>
                    <dd>{fmtDelta(log.tank_delta)}</dd>
                  </div>
                </dl>
                <p className="text-muted-foreground">
                  {log.entry_type === 'variance'
                    ? `目標 ${log.variance_target}（前 ${log.variance_base}）`
                    : log.note || '—'}
                </p>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    disabled={pending}
                    onClick={() => setDeleteTarget(log)}
                  >
                    刪除
                  </Button>
                )}
              </li>
            ))}
          </ul>

          <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="px-3 py-2 text-left font-medium">#</th>
                  <th className="px-3 py-2 text-left font-medium">類型</th>
                  <th className="px-3 py-2 text-left font-medium">公司／油公司</th>
                  <th className="px-3 py-2 text-left font-medium">設備</th>
                  <th className="px-3 py-2 text-right font-medium">油錶Δ</th>
                  <th className="px-3 py-2 text-right font-medium">油缸Δ</th>
                  <th className="px-3 py-2 text-left font-medium">備註</th>
                  {canEdit && <th className="px-3 py-2 text-left font-medium" />}
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.fuel_log_id} className="border-b last:border-0">
                    <td className="px-3 py-2 font-mono">{log.fuel_log_no}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline">{FUEL_ENTRY_LABELS[log.entry_type]}</Badge>
                    </td>
                    <td className="px-3 py-2">{displayCompany(log)}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {[log.equipment_label, log.event_time?.slice(0, 5), log.hour_meter != null ? `機鐘 ${log.hour_meter}` : null]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtDelta(log.meter_delta)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{fmtDelta(log.tank_delta)}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {log.entry_type === 'variance'
                        ? `目標 ${log.variance_target}（前 ${log.variance_base}）`
                        : log.note || '—'}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => setDeleteTarget(log)}
                        >
                          刪除
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>刪除油表紀錄？</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `會刪除 #${deleteTarget.fuel_log_no}（${FUEL_ENTRY_LABELS[deleteTarget.entry_type]} · ${displayCompany(deleteTarget)}）。`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button
              variant="destructive"
              disabled={pending || !deleteTarget}
              onClick={() => {
                if (!deleteTarget) return
                const id = deleteTarget.fuel_log_id
                start(async () => {
                  const result = await deleteFuelLog(yard, id)
                  if (result.error) toast.error(result.error)
                  else {
                    toast.success(result.ok)
                    setDeleteTarget(null)
                  }
                })
              }}
            >
              {pending ? '刪除中…' : '確認刪除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  return log.company_name
}

function StatCompact({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold tabular-nums">
        {value.toLocaleString('en-HK', { maximumFractionDigits: 2 })}
      </span>
    </span>
  )
}

function fmtDelta(n: number) {
  const v = Number(n)
  if (v > 0) return `+${v}`
  return String(v)
}

function AddFuelForm({
  yard,
  date,
  parties,
  defaultCompany,
  defaultSupplier,
  varianceDefault = null,
  recentEquipment = [],
  recentCompanies = [],
  recentSuppliers = [],
}: {
  yard: string
  date: string
  parties: FuelParty[]
  defaultCompany: string
  defaultSupplier: string
  varianceDefault?: number | null
  recentEquipment?: string[]
  recentCompanies?: string[]
  recentSuppliers?: string[]
}) {
  const [pending, start] = useTransition()
  const formRef = useRef<HTMLFormElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const [entryType, setEntryType] = useState<FuelEntryType>('consumption')
  const [amount, setAmount] = useState('')
  const [companyName, setCompanyName] = useState(defaultCompany)
  const [equipmentLabel, setEquipmentLabel] = useState('')
  const [hourMeter, setHourMeter] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [supplierName, setSupplierName] = useState(defaultSupplier)
  const [note, setNote] = useState('')
  const [meterDelta, setMeterDelta] = useState('')
  const [tankDelta, setTankDelta] = useState('')
  const [varianceTarget, setVarianceTarget] = useState(
    varianceDefault === null || varianceDefault === undefined ? '' : String(varianceDefault),
  )

  const companyOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'equipment_company').map((p) => p.name)
    return uniquePreserve([...recentCompanies, ...fromParties])
  }, [parties, recentCompanies])

  const supplierOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'supplier').map((p) => p.name)
    return uniquePreserve([...recentSuppliers, ...fromParties])
  }, [parties, recentSuppliers])

  const amountNum = num(amount)
  const derivedHint =
    entryType === 'consumption' && amountNum != null
      ? `會記 油錶 +${amountNum}／油缸 −${amountNum}`
      : entryType === 'refill' && amountNum != null
        ? `會記 油缸 +${amountNum}`
        : null

  function onFieldEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
    e.preventDefault()
    const moved = focusNextField(e.currentTarget, FUEL_FIELD, formRef.current)
    if (!moved) formRef.current?.requestSubmit()
  }

  function switchType(type: FuelEntryType) {
    setEntryType(type)
    if (type === 'refill' && !supplierName.trim()) setSupplierName(defaultSupplier)
    if (type === 'consumption' && !companyName.trim()) setCompanyName(defaultCompany)
    if (type === 'variance' && !varianceTarget.trim() && varianceDefault != null) {
      setVarianceTarget(String(varianceDefault))
    }
  }

  return (
    <form
      ref={formRef}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const company =
            entryType === 'refill'
              ? supplierName.trim() || defaultSupplier
              : entryType === 'variance' || entryType === 'adjustment'
                ? companyName.trim() || defaultCompany
                : companyName.trim()
          const result = await addFuelLog({
            yard,
            date,
            entryType,
            amount: num(amount),
            companyName: company,
            equipmentLabel: equipmentLabel || null,
            hourMeter: num(hourMeter),
            eventTime: eventTime || null,
            supplierName: entryType === 'refill' ? company : null,
            // Keep one company for consumption; no second「設備公司」field.
            equipmentCompany: entryType === 'consumption' ? company : null,
            note: note || null,
            meterDelta: num(meterDelta),
            tankDelta: num(tankDelta),
            varianceTarget: num(varianceTarget),
          })
          if (result.error) toast.error(result.error)
          else {
            toast.success(result.ok)
            setAmount('')
            setEquipmentLabel('')
            setHourMeter('')
            setEventTime('')
            setNote('')
            setMeterDelta('')
            setTankDelta('')
            setVarianceTarget(varianceDefault != null ? String(varianceDefault) : '')
            // Keep last company / oil company for next entry.
            queueMicrotask(() => {
              if (amountRef.current) amountRef.current.focus()
              else formRef.current?.querySelector<HTMLElement>(FUEL_FIELD)?.focus()
            })
          }
        })
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">新增紀錄</h2>
        <p className="text-sm text-muted-foreground">
          用油：加油錶、減油缸。入油：只加油缸。公司會記住上次；撳常用名快選。Enter 跳欄，最後 Enter 加入。
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(FUEL_ENTRY_LABELS) as FuelEntryType[]).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => switchType(type)}
            className={cn(
              'rounded-md border px-3 py-2 text-sm',
              entryType === type ? 'bg-primary text-primary-foreground' : 'bg-background',
            )}
          >
            {FUEL_ENTRY_LABELS[type]}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {(entryType === 'consumption' || entryType === 'refill') && (
          <Field label="數量" htmlFor="fuel-amount">
            <Input
              id="fuel-amount"
              ref={amountRef}
              data-fuel-field
              inputMode="decimal"
              enterKeyHint="next"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onKeyDown={onFieldEnter}
              className="h-10"
              required
            />
            {derivedHint && <p className="text-xs text-muted-foreground">{derivedHint}</p>}
          </Field>
        )}
        {entryType === 'adjustment' && (
          <>
            <Field label="油錶Δ" htmlFor="fuel-meter">
              <Input
                id="fuel-meter"
                data-fuel-field
                inputMode="decimal"
                enterKeyHint="next"
                value={meterDelta}
                onChange={(e) => setMeterDelta(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
            <Field label="油缸Δ" htmlFor="fuel-tank">
              <Input
                id="fuel-tank"
                data-fuel-field
                inputMode="decimal"
                enterKeyHint="next"
                value={tankDelta}
                onChange={(e) => setTankDelta(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
          </>
        )}
        {entryType === 'variance' && (
          <Field label="目標油缸" htmlFor="fuel-target">
            <Input
              id="fuel-target"
              data-fuel-field
              inputMode="decimal"
              enterKeyHint="next"
              value={varianceTarget}
              onChange={(e) => setVarianceTarget(e.target.value)}
              onKeyDown={onFieldEnter}
              className="h-10"
              required
            />
          </Field>
        )}

        {entryType === 'refill' ? (
          <SuggestField
            label="油公司"
            htmlFor="fuel-supplier"
            listId="fuel-suppliers"
            value={supplierName}
            options={supplierOptions}
            onChange={setSupplierName}
            onKeyDown={onFieldEnter}
            required
          />
        ) : entryType === 'consumption' ? (
          <SuggestField
            label="用油公司"
            htmlFor="fuel-company"
            listId="fuel-companies"
            value={companyName}
            options={companyOptions}
            onChange={setCompanyName}
            onKeyDown={onFieldEnter}
            required
          />
        ) : (
          <SuggestField
            label="公司"
            htmlFor="fuel-company"
            listId="fuel-companies"
            value={companyName}
            options={companyOptions}
            onChange={setCompanyName}
            onKeyDown={onFieldEnter}
            required
          />
        )}

        {entryType === 'consumption' && (
          <>
            <SuggestField
              label="設備"
              htmlFor="fuel-equip"
              listId="fuel-equipment"
              value={equipmentLabel}
              options={recentEquipment}
              onChange={setEquipmentLabel}
              onKeyDown={onFieldEnter}
              placeholder="例如 K10"
            />
            <Field label="時間" htmlFor="fuel-time">
              <Input
                id="fuel-time"
                data-fuel-field
                type="time"
                step={300}
                enterKeyHint="next"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
            <Field label="機鐘" htmlFor="fuel-hour">
              <Input
                id="fuel-hour"
                data-fuel-field
                inputMode="decimal"
                enterKeyHint="next"
                value={hourMeter}
                onChange={(e) => setHourMeter(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
          </>
        )}
        <Field label="備註" htmlFor="fuel-note">
          <Input
            id="fuel-note"
            data-fuel-field
            enterKeyHint="done"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={onFieldEnter}
            className="h-10"
          />
        </Field>
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? '儲存中…' : '加入'}
        </Button>
      </div>
    </form>
  )
}

function SuggestField({
  label,
  htmlFor,
  listId,
  value,
  options,
  onChange,
  onKeyDown,
  placeholder,
  required,
}: {
  label: string
  htmlFor: string
  listId: string
  value: string
  options: string[]
  onChange: (value: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  placeholder?: string
  required?: boolean
}) {
  return (
    <Field label={label} htmlFor={htmlFor}>
      {options.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label}常用`}>
          {options.slice(0, 8).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onChange(name)}
              className={cn(
                'rounded-md border px-2.5 py-1 text-xs',
                value === name ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted',
              )}
              aria-pressed={value === name}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <Input
        id={htmlFor}
        data-fuel-field
        list={listId}
        enterKeyHint="next"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        className="h-10"
        required={required}
      />
      <datalist id={listId}>
        {options.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </Field>
  )
}

function uniquePreserve(values: string[]) {
  const out: string[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const name = value.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
    </div>
  )
}
