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
import { addFuelLog, deleteFuelLog, ensureFuelBalance, updateFuelLog } from '@/app/(app)/[yard]/fuel/actions'
import { SheetEmpty } from '@/components/sheet/sheet-empty'
import { hkNowRounded, roundHHmmTo5 } from '@/lib/dates'
import { focusNextField } from '@/lib/form-focus'
import {
  FUEL_ENTRY_LABELS,
  FUEL_FORM_ENTRY_TYPES,
  FUEL_MAIN_TANK_NAME,
  formatFuelDelta,
  formatFuelPlateOrHour,
  formatFuelQty,
  refillAffectsTank,
  tankDeltaForBalance,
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
  varianceDefault = 150,
  recentEquipment = [],
  recentCompanies = [],
  recentSuppliers = [],
  recentRefillTargets = [],
  defaultCompany,
  defaultSupplier,
  defaultRefillTarget = FUEL_MAIN_TANK_NAME,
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
  recentRefillTargets?: string[]
  defaultCompany: string
  defaultSupplier: string
  defaultRefillTarget?: string
}) {
  const [pending, start] = useTransition()
  const [deleteTarget, setDeleteTarget] = useState<FuelLog | null>(null)
  const [editTarget, setEditTarget] = useState<FuelLog | null>(null)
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
    const tankDelta = logs.reduce((s, l) => s + tankDeltaForBalance(l), 0)
    const inTotal = logs.filter((l) => l.entry_type === 'refill').reduce((s, l) => s + Number(l.tank_delta), 0)
    const outTotal = logs.filter((l) => l.entry_type === 'consumption').reduce((s, l) => s + Number(l.meter_delta), 0)
    const varianceTotal = logs.filter((l) => l.entry_type === 'variance').reduce((s, l) => s + Number(l.tank_delta), 0)
    return {
      openingMeter,
      openingTank,
      closingMeter: openingMeter + meterDelta,
      closingTank: openingTank + tankDelta,
      inTotal,
      outTotal,
      varianceTotal,
    }
  }, [balance, logs])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-card px-3 py-2 text-sm">
        <StatCompact label="開市油錶" value={totals.openingMeter} />
        <StatCompact label="開市油缸" value={totals.openingTank} />
        <StatCompact label="結餘油錶" value={totals.closingMeter} />
        <StatCompact label="結餘油缸" value={totals.closingTank} />
        {varianceDefault != null && (
          <span className="text-xs text-muted-foreground">
            每次出油令油缸低於 {formatFuelQty(varianceDefault)}，會另加一筆固定順差，補回 {formatFuelQty(varianceDefault)}。該筆數字唔會再加大；再跌低會再加一筆。之後入油唔會令順差消失。出油入錯刪走後，剩餘順差要人手刪除。
          </span>
        )}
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
          defaultRefillTarget={defaultRefillTarget}
          varianceDefault={varianceDefault}
          recentEquipment={recentEquipment}
          recentCompanies={recentCompanies}
          recentSuppliers={recentSuppliers}
          recentRefillTargets={recentRefillTargets}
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
                  <span className="font-mono font-semibold">#{log.day_seq}</span>
                  <Badge variant="outline">{FUEL_ENTRY_LABELS[log.entry_type]}</Badge>
                </div>
                {log.entry_type !== 'variance' && <p>{displayCompany(log)}</p>}
                {log.entry_type !== 'variance' && (
                  <p className="font-mono text-xs text-muted-foreground">
                    {[formatFuelPlateOrHour(log), log.event_time?.slice(0, 5)].filter(Boolean).join(' · ') || '—'}
                  </p>
                )}
                <dl className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      {log.entry_type === 'variance' ? '順差' : '油錶Δ'}
                    </dt>
                    <dd>
                      {log.entry_type === 'variance'
                        ? formatFuelQty(log.tank_delta)
                        : formatFuelDelta(log.meter_delta)}
                    </dd>
                  </div>
                  {log.entry_type !== 'variance' && (
                    <div>
                      <dt className="text-xs text-muted-foreground">油缸Δ</dt>
                      <dd>{formatFuelDelta(log.tank_delta)}</dd>
                    </div>
                  )}
                </dl>
                <p className="text-muted-foreground">
                  {log.entry_type === 'variance'
                    ? `目標 ${formatFuelQty(log.variance_target)}（前 ${formatFuelQty(log.variance_base)}）`
                    : log.note || '—'}
                </p>
                {canEdit && (
                  <div className="flex flex-wrap gap-1">
                    {log.entry_type !== 'variance' && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => setEditTarget(log)}
                      >
                        修改
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={pending}
                      onClick={() => setDeleteTarget(log)}
                    >
                      刪除
                    </Button>
                  </div>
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
                  <th className="px-3 py-2 text-left font-medium">公司</th>
                  <th className="px-3 py-2 text-left font-medium">車牌／機鐘</th>
                  <th className="px-3 py-2 text-left font-medium">時間</th>
                  <th className="px-3 py-2 text-right font-medium">自用</th>
                  <th className="px-3 py-2 text-right font-medium">來油</th>
                  <th className="px-3 py-2 text-right font-medium">順差</th>
                  <th className="px-3 py-2 text-left font-medium">備註</th>
                  {canEdit && <th className="px-3 py-2 text-left font-medium" />}
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <tr key={log.fuel_log_id} className="border-b last:border-0">
                    <td className="px-3 py-2 font-mono">{log.day_seq}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline">{FUEL_ENTRY_LABELS[log.entry_type]}</Badge>
                    </td>
                    <td className="px-3 py-2">{log.entry_type === 'variance' ? '' : displayCompany(log)}</td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {log.entry_type === 'variance' ? '' : formatFuelPlateOrHour(log) || '—'}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">
                      {log.entry_type === 'variance' ? '' : log.event_time?.slice(0, 5) || '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {log.entry_type === 'consumption' ? formatFuelQty(log.meter_delta) : ''}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {log.entry_type === 'refill' ? formatFuelQty(log.tank_delta) : ''}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {log.entry_type === 'variance' ? formatFuelQty(log.tank_delta) : ''}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {log.entry_type === 'variance'
                        ? `目標 ${formatFuelQty(log.variance_target)}（前 ${formatFuelQty(log.variance_base)}）`
                        : log.note || '—'}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {log.entry_type !== 'variance' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={pending}
                              onClick={() => setEditTarget(log)}
                            >
                              修改
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={pending}
                            onClick={() => setDeleteTarget(log)}
                          >
                            刪除
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <EditFuelDialog
        yard={yard}
        log={editTarget}
        parties={parties}
        pending={pending}
        start={start}
        onClose={() => setEditTarget(null)}
      />

      <Dialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>刪除油表紀錄？</DialogTitle>
            <DialogDescription>
              {deleteTarget?.entry_type === 'variance'
                ? `會刪除 #${deleteTarget.day_seq} 順差。出油入錯並刪走之後，順差唔會自動消失，要喺度人手刪除。如果該處油缸仍然低於目標，刪走之後會再自動補返一筆固定順差。`
                : deleteTarget?.entry_type === 'consumption' && logs.some((log) => log.entry_type === 'variance')
                  ? `會刪除 #${deleteTarget.day_seq}（${FUEL_ENTRY_LABELS[deleteTarget.entry_type]} · ${displayCompany(deleteTarget)}）。順序號會自動補上。如果呢筆出油曾經令油缸跌破目標，刪走之後剩餘順差要人手再刪。`
                  : deleteTarget
                    ? `會刪除 #${deleteTarget.day_seq}（${FUEL_ENTRY_LABELS[deleteTarget.entry_type]} · ${displayCompany(deleteTarget)}）。順序號會自動補上。`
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

function EditFuelDialog({
  yard,
  log,
  parties,
  pending,
  start,
  onClose,
}: {
  yard: string
  log: FuelLog | null
  parties: FuelParty[]
  pending: boolean
  start: (fn: () => void) => void
  onClose: () => void
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const [amount, setAmount] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [equipmentLabel, setEquipmentLabel] = useState('')
  const [hourMeter, setHourMeter] = useState('')
  const [eventTime, setEventTime] = useState('')
  const [vehiclePlate, setVehiclePlate] = useState('')
  const [refillTarget, setRefillTarget] = useState(FUEL_MAIN_TANK_NAME)
  const [supplierName, setSupplierName] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!log) return
    const refill = log.entry_type === 'refill'
    setAmount(String(refill ? log.tank_delta : log.meter_delta))
    setCompanyName(log.company_name || '')
    setEquipmentLabel(log.equipment_label || '')
    setHourMeter(log.hour_meter == null ? '' : String(log.hour_meter))
    setEventTime(log.event_time?.slice(0, 5) || '')
    setVehiclePlate(log.vehicle_plate || '')
    setRefillTarget(log.refill_target?.trim() || FUEL_MAIN_TANK_NAME)
    setSupplierName(log.supplier_name || log.company_name || '')
    setNote(log.note || '')
  }, [log])

  const companyOptions = parties.filter((p) => p.kind === 'equipment_company').map((p) => p.name)
  const supplierOptions = parties.filter((p) => p.kind === 'supplier').map((p) => p.name)
  const equipmentOptions = parties.filter((p) => p.kind === 'equipment').map((p) => p.name)
  const refillTargetOptions = uniquePreserve([
    FUEL_MAIN_TANK_NAME,
    ...parties.filter((p) => p.kind === 'refill_target').map((p) => p.name),
  ])
  const isRefill = log?.entry_type === 'refill'
  const affectsTank = refillAffectsTank(refillTarget)

  function onFieldEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
    e.preventDefault()
    const moved = focusNextField(e.currentTarget, FUEL_FIELD, formRef.current)
    if (!moved) formRef.current?.requestSubmit()
  }

  return (
    <Dialog open={log !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>修改油表紀錄</DialogTitle>
          <DialogDescription>
            {log
              ? `修改 #${log.day_seq} ${FUEL_ENTRY_LABELS[log.entry_type]}。改數量之後，緊接嗰筆自動順差會按新結餘重計；如果改完油缸已唔再低過目標，剩餘順差要人手刪除。`
              : ''}
          </DialogDescription>
        </DialogHeader>
        {log && (
          <form
            ref={formRef}
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault()
              const company = isRefill ? supplierName.trim() : companyName.trim()
              const target = isRefill ? refillTarget.trim() || FUEL_MAIN_TANK_NAME : null
              start(async () => {
                const result = await updateFuelLog({
                  yard,
                  fuelLogId: log.fuel_log_id,
                  amount: num(amount),
                  companyName: company,
                  equipmentLabel: isRefill ? null : equipmentLabel || null,
                  hourMeter: isRefill ? null : num(hourMeter),
                  eventTime: eventTime.trim() ? roundHHmmTo5(eventTime) : null,
                  vehiclePlate: isRefill ? vehiclePlate || null : null,
                  supplierName: isRefill ? company : null,
                  equipmentCompany: isRefill ? null : company,
                  note: note || null,
                  refillTarget: target,
                  affectsTank: isRefill ? refillAffectsTank(target) : true,
                })
                if (result.error) toast.error(result.error)
                else {
                  toast.success(result.ok)
                  onClose()
                }
              })
            }}
          >
            {isRefill ? (
              <>
                <SuggestField
                  label="油公司"
                  htmlFor="fuel-edit-supplier"
                  listId="fuel-edit-suppliers"
                  value={supplierName}
                  options={supplierOptions}
                  onChange={setSupplierName}
                  onKeyDown={onFieldEnter}
                  required
                />
                <SuggestField
                  label="入油設備"
                  htmlFor="fuel-edit-refill-target"
                  listId="fuel-edit-refill-targets"
                  value={refillTarget}
                  options={refillTargetOptions}
                  onChange={setRefillTarget}
                  onKeyDown={onFieldEnter}
                  required
                />
                <Field label="車牌" htmlFor="fuel-edit-plate">
                  <Input
                    id="fuel-edit-plate"
                    data-fuel-field
                    value={vehiclePlate}
                    onChange={(e) => setVehiclePlate(e.target.value)}
                    onKeyDown={onFieldEnter}
                    className="h-10"
                    placeholder={affectsTank ? '油車車牌（可選）' : '可留空'}
                  />
                </Field>
              </>
            ) : (
              <>
                <SuggestField
                  label="用油公司"
                  htmlFor="fuel-edit-company"
                  listId="fuel-edit-companies"
                  value={companyName}
                  options={companyOptions}
                  onChange={setCompanyName}
                  onKeyDown={onFieldEnter}
                  required
                />
                <SuggestField
                  label="設備"
                  htmlFor="fuel-edit-equip"
                  listId="fuel-edit-equipment"
                  value={equipmentLabel}
                  options={equipmentOptions}
                  onChange={setEquipmentLabel}
                  onKeyDown={onFieldEnter}
                />
                <Field label="機鐘" htmlFor="fuel-edit-hour">
                  <Input
                    id="fuel-edit-hour"
                    data-fuel-field
                    inputMode="decimal"
                    value={hourMeter}
                    onChange={(e) => setHourMeter(e.target.value)}
                    onKeyDown={onFieldEnter}
                    className="h-10"
                  />
                </Field>
              </>
            )}
            <Field label="數量" htmlFor="fuel-edit-amount">
              <Input
                id="fuel-edit-amount"
                data-fuel-field
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
                required
              />
            </Field>
            <Field label="時間" htmlFor="fuel-edit-time">
              <Input
                id="fuel-edit-time"
                data-fuel-field
                type="time"
                step={300}
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                onBlur={() => {
                  if (eventTime.trim()) setEventTime(roundHHmmTo5(eventTime))
                }}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
            <Field label="備註" htmlFor="fuel-edit-note">
              <Input
                id="fuel-edit-note"
                data-fuel-field
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>取消</DialogClose>
              <Button type="submit" disabled={pending}>
                {pending ? '儲存中…' : '儲存修改'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'variance') return ''
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  return log.company_name
}

function StatCompact({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold tabular-nums">{formatFuelQty(value)}</span>
    </span>
  )
}

function AddFuelForm({
  yard,
  date,
  parties,
  defaultCompany,
  defaultSupplier,
  defaultRefillTarget = FUEL_MAIN_TANK_NAME,
  varianceDefault = 150,
  recentEquipment = [],
  recentCompanies = [],
  recentSuppliers = [],
  recentRefillTargets = [],
}: {
  yard: string
  date: string
  parties: FuelParty[]
  defaultCompany: string
  defaultSupplier: string
  defaultRefillTarget?: string
  varianceDefault?: number | null
  recentEquipment?: string[]
  recentCompanies?: string[]
  recentSuppliers?: string[]
  recentRefillTargets?: string[]
}) {
  const [pending, start] = useTransition()
  const formRef = useRef<HTMLFormElement>(null)
  const firstFieldRef = useRef<HTMLInputElement>(null)
  const [entryType, setEntryType] = useState<FuelEntryType>('consumption')
  const [amount, setAmount] = useState('')
  const [companyName, setCompanyName] = useState(defaultCompany)
  const [equipmentLabel, setEquipmentLabel] = useState('')
  const [hourMeter, setHourMeter] = useState('')
  const [eventTime, setEventTime] = useState(() => hkNowRounded())
  const [vehiclePlate, setVehiclePlate] = useState('')
  const [refillTarget, setRefillTarget] = useState(defaultRefillTarget)
  const [supplierName, setSupplierName] = useState(defaultSupplier)
  const [note, setNote] = useState('')

  const companyOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'equipment_company').map((p) => p.name)
    return uniquePreserve([...recentCompanies, ...fromParties])
  }, [parties, recentCompanies])

  const supplierOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'supplier').map((p) => p.name)
    return uniquePreserve([...recentSuppliers, ...fromParties])
  }, [parties, recentSuppliers])

  const equipmentOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'equipment').map((p) => p.name)
    return uniquePreserve([...fromParties, ...recentEquipment])
  }, [parties, recentEquipment])

  const refillTargetOptions = useMemo(() => {
    const fromParties = parties.filter((p) => p.kind === 'refill_target').map((p) => p.name)
    return uniquePreserve([FUEL_MAIN_TANK_NAME, ...fromParties, ...recentRefillTargets])
  }, [parties, recentRefillTargets])

  const amountNum = num(amount)
  const affectsTank = refillAffectsTank(refillTarget)
  const derivedHint =
    entryType === 'consumption' && amountNum != null
      ? `會記 油錶 +${amountNum}／油缸 −${amountNum}`
      : entryType === 'refill' && amountNum != null
        ? affectsTank
          ? `會記 大油缸 +${amountNum}${varianceDefault != null ? `；已有順差會留低，唔會因今次入油消失` : ''}`
          : `只記錄入油至「${refillTarget.trim() || '入油設備'}」，唔會改大油缸結餘`
        : null

  function onFieldEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
    e.preventDefault()
    const moved = focusNextField(e.currentTarget, FUEL_FIELD, formRef.current)
    if (!moved) formRef.current?.requestSubmit()
  }

  function switchType(type: FuelEntryType) {
    setEntryType(type)
    if (type === 'refill') {
      if (!supplierName.trim()) setSupplierName(defaultSupplier)
      if (!refillTarget.trim()) setRefillTarget(defaultRefillTarget)
      if (!eventTime.trim()) setEventTime(hkNowRounded())
    }
    if (type === 'consumption') {
      if (!companyName.trim()) setCompanyName(defaultCompany)
      if (!eventTime.trim()) setEventTime(hkNowRounded())
    }
    queueMicrotask(() => formRef.current?.querySelector<HTMLElement>(FUEL_FIELD)?.focus())
  }

  return (
    <form
      ref={formRef}
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const company =
            entryType === 'refill' ? supplierName.trim() || defaultSupplier : companyName.trim()
          const target =
            entryType === 'refill' ? refillTarget.trim() || defaultRefillTarget : null
          const roundedTime = eventTime.trim() ? roundHHmmTo5(eventTime) : null
          const result = await addFuelLog({
            yard,
            date,
            entryType,
            amount: num(amount),
            companyName: company,
            equipmentLabel: equipmentLabel || null,
            hourMeter: num(hourMeter),
            eventTime: roundedTime,
            vehiclePlate: vehiclePlate || null,
            supplierName: entryType === 'refill' ? company : null,
            equipmentCompany: entryType === 'consumption' ? company : null,
            note: note || null,
            varianceTarget: varianceDefault,
            refillTarget: target,
            affectsTank: entryType === 'refill' ? refillAffectsTank(target) : true,
          })
          if (result.error) toast.error(result.error)
          else {
            toast.success(result.ok)
            setAmount('')
            setEquipmentLabel('')
            setHourMeter('')
            setEventTime(hkNowRounded())
            setVehiclePlate('')
            setRefillTarget(defaultRefillTarget)
            setNote('')
            queueMicrotask(() => {
              if (firstFieldRef.current) firstFieldRef.current.focus()
              else formRef.current?.querySelector<HTMLElement>(FUEL_FIELD)?.focus()
            })
          }
        })
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">新增紀錄</h2>
        <p className="text-sm text-muted-foreground">
          直線輸入；Enter 跳下一欄，最後 Enter 加入。每次出油令油缸低於目標，會另加一筆固定順差補回目標；該筆數字唔會再加大。之後入油唔會令順差消失。出油入錯刪走後，剩餘順差要人手刪除。入油揀「大油缸」先會改大油缸結餘，發電機等只作記錄。
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FUEL_FORM_ENTRY_TYPES.map((type) => (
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

      <div className="flex max-w-md flex-col gap-3">
        {entryType === 'consumption' ? (
          <>
            <SuggestField
              label="用油公司"
              htmlFor="fuel-company"
              listId="fuel-companies"
              value={companyName}
              options={companyOptions}
              onChange={setCompanyName}
              onKeyDown={onFieldEnter}
              inputRef={firstFieldRef}
              required
            />
            <SuggestField
              label="設備"
              htmlFor="fuel-equip"
              listId="fuel-equipment"
              value={equipmentLabel}
              options={equipmentOptions}
              onChange={setEquipmentLabel}
              onKeyDown={onFieldEnter}
              placeholder="例如 K10"
            />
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
            <Field label="數量" htmlFor="fuel-amount">
              <Input
                id="fuel-amount"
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
            <Field label="時間" htmlFor="fuel-time">
              <Input
                id="fuel-time"
                data-fuel-field
                type="time"
                step={300}
                enterKeyHint="next"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                onBlur={() => {
                  if (eventTime.trim()) setEventTime(roundHHmmTo5(eventTime))
                }}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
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
          </>
        ) : (
          <>
            <SuggestField
              label="油公司"
              htmlFor="fuel-supplier"
              listId="fuel-suppliers"
              value={supplierName}
              options={supplierOptions}
              onChange={setSupplierName}
              onKeyDown={onFieldEnter}
              inputRef={firstFieldRef}
              required
            />
            <SuggestField
              label="入油設備"
              htmlFor="fuel-refill-target"
              listId="fuel-refill-targets"
              value={refillTarget}
              options={refillTargetOptions}
              onChange={setRefillTarget}
              onKeyDown={onFieldEnter}
              placeholder={FUEL_MAIN_TANK_NAME}
              required
            />
            <Field label="車牌" htmlFor="fuel-plate">
              <Input
                id="fuel-plate"
                data-fuel-field
                enterKeyHint="next"
                value={vehiclePlate}
                onChange={(e) => setVehiclePlate(e.target.value)}
                onKeyDown={onFieldEnter}
                className="h-10"
                placeholder={affectsTank ? '油車車牌（可選）' : '可留空'}
              />
            </Field>
            <Field label="數量" htmlFor="fuel-amount">
              <Input
                id="fuel-amount"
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
            <Field label="時間" htmlFor="fuel-refill-time">
              <Input
                id="fuel-refill-time"
                data-fuel-field
                type="time"
                step={300}
                enterKeyHint="next"
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                onBlur={() => {
                  if (eventTime.trim()) setEventTime(roundHHmmTo5(eventTime))
                }}
                onKeyDown={onFieldEnter}
                className="h-10"
              />
            </Field>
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
          </>
        )}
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
  inputRef,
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
  inputRef?: React.RefObject<HTMLInputElement | null>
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
        ref={inputRef}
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
