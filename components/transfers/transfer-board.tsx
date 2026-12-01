'use client'

import { useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  cancelTransfer,
  confirmTransfer,
  createDraftTransfer,
  saveTransferPair,
} from '@/app/(app)/[yard]/transfers/actions'
import { NEW_CUSTOMER, type CustomerOption } from '@/lib/fridge-types'
import { sanitizeTemp } from '@/lib/temp-input'
import { SheetEmpty } from '@/components/sheet/sheet-empty'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  FREEZE_LABELS,
  STATUS_LABELS,
  type CargoTransfer,
  type FreezeOption,
  type LadenCandidate,
  type TransferContainerType,
  type TransferDateMode,
} from '@/lib/transfer-types'
import { cn } from '@/lib/utils'

function Choice({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant={active ? 'default' : 'outline'}
      aria-pressed={active}
      onClick={onClick}
      className="h-10 flex-1"
    >
      {children}
    </Button>
  )
}

function pairLadenOptions(pair: CargoTransfer['pairs'][number], customerLaden: LadenCandidate[], all: LadenCandidate[]) {
  return [
    ...customerLaden,
    ...(pair.laden_fridge_log_id ? all.filter((c) => c.id === pair.laden_fridge_log_id) : []),
  ].filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i)
}

export function TransferBoard({
  yard,
  date,
  canEdit,
  transfers,
  customers,
  ladenCandidates,
}: {
  yard: string
  date: string
  canEdit: boolean
  transfers: CargoTransfer[]
  customers: CustomerOption[]
  ladenCandidates: LadenCandidate[]
}) {
  return (
    <div className="flex flex-col gap-6">
      {canEdit && <CreateTransferForm yard={yard} date={date} customers={customers} />}
      {transfers.length === 0 ? (
        <SheetEmpty>呢日未有過貨表。</SheetEmpty>
      ) : (
        <ul className="flex flex-col gap-4">
          {transfers.map((t) => (
            <li key={t.transfer_id}>
              <TransferCard
                yard={yard}
                transfer={t}
                canEdit={canEdit && t.status === 'draft'}
                ladenCandidates={ladenCandidates}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function CreateTransferForm({
  yard,
  date,
  customers,
}: {
  yard: string
  date: string
  customers: CustomerOption[]
}) {
  const [pending, start] = useTransition()
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? NEW_CUSTOMER)
  const [customerName, setCustomerName] = useState('')
  const [dateMode, setDateMode] = useState<TransferDateMode>('today')
  const [containerType, setContainerType] = useState<TransferContainerType>('reefer')
  const [quantity, setQuantity] = useState(1)

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const result = await createDraftTransfer({
            yard,
            date,
            customerId,
            customerName,
            dateMode,
            containerType,
            quantity,
          })
          if (result.error) toast.error(result.error)
          else toast.success(result.ok)
        })
      }}
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-semibold">新增過貨表</h2>
        <p className="text-sm text-muted-foreground">一步建立草稿，再喺下面配對原重／過吉同打凍設定。</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor="tf-customer">客戶</Label>
          <select
            id="tf-customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="h-10 rounded-md border bg-background px-3 text-sm"
          >
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value={NEW_CUSTOMER}>＋ 手動輸入</option>
          </select>
          {customerId === NEW_CUSTOMER && (
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="客戶名稱"
              className="h-10"
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="tf-qty">數量（對數）</Label>
          <Input
            id="tf-qty"
            type="number"
            min={1}
            max={999}
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value) || 1)}
            className="h-10"
          />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">日期模式</legend>
        <div className="flex gap-2">
          {(Object.keys(DATE_MODE_LABELS) as TransferDateMode[]).map((mode) => (
            <Choice key={mode} active={dateMode === mode} onClick={() => setDateMode(mode)}>
              {DATE_MODE_LABELS[mode]}
            </Choice>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">櫃型</legend>
        <div className="flex gap-2">
          {(Object.keys(CONTAINER_TYPE_LABELS) as TransferContainerType[]).map((type) => (
            <Choice key={type} active={containerType === type} onClick={() => setContainerType(type)}>
              {CONTAINER_TYPE_LABELS[type]}
            </Choice>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          雪櫃＋非「之前」會連動雪櫃表：原重 08:00 停凍離場，打凍過吉會匯入。
        </p>
      </fieldset>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? '建立中…' : '建立草稿'}
        </Button>
      </div>
    </form>
  )
}

function TransferCard({
  yard,
  transfer,
  canEdit,
  ladenCandidates,
}: {
  yard: string
  transfer: CargoTransfer
  canEdit: boolean
  ladenCandidates: LadenCandidate[]
}) {
  const [pending, start] = useTransition()
  const customerLaden = useMemo(
    () => ladenCandidates.filter((c) => !transfer.customer_id || c.customer_id === transfer.customer_id),
    [ladenCandidates, transfer.customer_id],
  )
  const linkFridge = transfer.container_type === 'reefer' && transfer.date_mode !== 'before'

  return (
    <article className="flex flex-col gap-4 rounded-lg border bg-card p-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">
              #{transfer.transfer_no} · {transfer.customer_name}
            </h3>
            <Badge variant={transfer.status === 'confirmed' ? 'default' : 'outline'}>
              {STATUS_LABELS[transfer.status]}
            </Badge>
            <Badge variant="secondary">{CONTAINER_TYPE_LABELS[transfer.container_type]}</Badge>
            <Badge variant="outline">{DATE_MODE_LABELS[transfer.date_mode]}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">{transfer.quantity} 對</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await confirmTransfer(yard, transfer.transfer_id)
                  if (result.error) toast.error(result.error)
                  else toast.success(result.ok)
                })
              }
            >
              確認過貨
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await cancelTransfer(yard, transfer.transfer_id)
                  if (result.error) toast.error(result.error)
                  else toast.success(result.ok)
                })
              }
            >
              取消草稿
            </Button>
          </div>
        )}
      </header>

      <ul className="flex flex-col gap-3 md:hidden">
        {transfer.pairs.map((pair) => (
          <li key={pair.id}>
            <PairEditor
              yard={yard}
              pair={pair}
              canEdit={canEdit}
              ladenOptions={pairLadenOptions(pair, customerLaden, ladenCandidates)}
              linkFridge={linkFridge}
              layout="card"
            />
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th className="px-2 py-2 text-left font-medium">#</th>
              <th className="px-2 py-2 text-left font-medium">原重</th>
              <th className="px-2 py-2 text-left font-medium">過吉</th>
              <th className="px-2 py-2 text-left font-medium">打凍</th>
              <th className="px-2 py-2 text-left font-medium">Set Point</th>
              {canEdit && <th className="px-2 py-2 text-left font-medium">狀態</th>}
            </tr>
          </thead>
          <tbody>
            {transfer.pairs.map((pair) => (
              <PairEditor
                key={pair.id}
                yard={yard}
                pair={pair}
                canEdit={canEdit}
                ladenOptions={pairLadenOptions(pair, customerLaden, ladenCandidates)}
                linkFridge={linkFridge}
                layout="row"
              />
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

function PairEditor({
  yard,
  pair,
  canEdit,
  ladenOptions,
  linkFridge,
  layout,
}: {
  yard: string
  pair: CargoTransfer['pairs'][number]
  canEdit: boolean
  ladenOptions: LadenCandidate[]
  linkFridge: boolean
  layout: 'row' | 'card'
}) {
  const [pending, start] = useTransition()
  const [saveError, setSaveError] = useState(false)
  const [ladenId, setLadenId] = useState(pair.laden_fridge_log_id ?? '')
  const [ladenNo, setLadenNo] = useState(pair.laden_container_no ?? '')
  const [emptyNo, setEmptyNo] = useState(pair.empty_container_no ?? '')
  const [freeze, setFreeze] = useState<FreezeOption>(pair.freeze_choice ?? 'freeze')
  const [setPoint, setSetPoint] = useState(pair.set_point?.toString() ?? '')
  const saved = useRef({
    ladenId: pair.laden_fridge_log_id ?? '',
    ladenNo: pair.laden_container_no ?? '',
    emptyNo: pair.empty_container_no ?? '',
    freeze: pair.freeze_choice ?? ('freeze' as FreezeOption),
    setPoint: pair.set_point?.toString() ?? '',
  })

  const dirty =
    ladenId !== saved.current.ladenId ||
    ladenNo !== saved.current.ladenNo ||
    emptyNo !== saved.current.emptyNo ||
    freeze !== saved.current.freeze ||
    setPoint !== saved.current.setPoint

  function persist(next?: {
    ladenId?: string
    ladenNo?: string
    emptyNo?: string
    freeze?: FreezeOption
    setPoint?: string
  }) {
    if (!canEdit) return
    const snapshot = {
      ladenId: next?.ladenId ?? ladenId,
      ladenNo: next?.ladenNo ?? ladenNo,
      emptyNo: next?.emptyNo ?? emptyNo,
      freeze: next?.freeze ?? freeze,
      setPoint: next?.setPoint ?? setPoint,
    }
    if (
      snapshot.ladenId === saved.current.ladenId &&
      snapshot.ladenNo === saved.current.ladenNo &&
      snapshot.emptyNo === saved.current.emptyNo &&
      snapshot.freeze === saved.current.freeze &&
      snapshot.setPoint === saved.current.setPoint
    ) {
      setSaveError(false)
      return
    }

    start(async () => {
      const sp = snapshot.setPoint.trim() === '' ? null : Number(snapshot.setPoint)
      const result = await saveTransferPair({
        yard,
        pairId: pair.id,
        ladenFridgeLogId: snapshot.ladenId || null,
        ladenContainerNo: snapshot.ladenNo || null,
        emptyContainerNo: snapshot.emptyNo,
        freezeChoice: snapshot.freeze,
        setPoint: Number.isFinite(sp as number) ? (sp as number) : null,
      })
      if (result.error) {
        toast.error(result.error)
        setSaveError(true)
        return
      }
      saved.current = snapshot
      setSaveError(false)
    })
  }

  const statusLabel = pending ? '儲存中…' : saveError ? '儲存失敗' : dirty ? '未存' : '已自動存'

  const ladenField = linkFridge ? (
    <select
      value={ladenId}
      onChange={(e) => {
        const id = e.target.value
        const hit = ladenOptions.find((c) => c.id === id)
        const nextLadenNo = hit?.container_no ?? ''
        const nextSetPoint =
          hit?.set_point != null && !setPoint ? String(hit.set_point) : setPoint
        setLadenId(id)
        setLadenNo(nextLadenNo)
        if (nextSetPoint !== setPoint) setSetPoint(nextSetPoint)
        persist({ ladenId: id, ladenNo: nextLadenNo, setPoint: nextSetPoint })
      }}
      onBlur={() => persist()}
      className="h-9 w-full min-w-40 rounded-md border bg-background px-2 text-sm"
      disabled={!canEdit}
    >
      <option value="">揀在場原重</option>
      {ladenOptions.map((c) => (
        <option key={c.id} value={c.id}>
          {c.container_no} · {c.customer_name}
        </option>
      ))}
    </select>
  ) : (
    <Input
      value={canEdit ? ladenNo : (pair.laden_container_no ?? '')}
      onChange={(e) => setLadenNo(e.target.value.toUpperCase())}
      onBlur={() => persist()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur()
      }}
      placeholder="原重櫃號"
      className="h-9 font-mono"
      disabled={!canEdit}
      readOnly={!canEdit}
    />
  )

  const emptyField = (
    <Input
      value={canEdit ? emptyNo : (pair.empty_container_no ?? '')}
      onChange={(e) => setEmptyNo(e.target.value.toUpperCase())}
      onBlur={() => persist()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur()
      }}
      placeholder="過吉櫃號"
      className="h-9 font-mono"
      disabled={!canEdit}
      readOnly={!canEdit}
    />
  )

  const freezeField = canEdit ? (
    <div className="flex flex-wrap gap-1">
      {(Object.keys(FREEZE_LABELS) as FreezeOption[]).map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => {
            setFreeze(opt)
            persist({ freeze: opt })
          }}
          className={cn(
            'rounded-md border px-2 py-1.5 text-xs',
            freeze === opt ? 'bg-primary text-primary-foreground' : 'bg-background',
          )}
        >
          {FREEZE_LABELS[opt]}
        </button>
      ))}
    </div>
  ) : (
    <span>{pair.freeze_choice ? FREEZE_LABELS[pair.freeze_choice] : '—'}</span>
  )

  const setPointField = canEdit ? (
    <Input
      value={setPoint}
      disabled={freeze !== 'freeze'}
      onChange={(e) => setSetPoint(sanitizeTemp(e.target.value))}
      onBlur={() => persist()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur()
      }}
      placeholder="可後補"
      className="h-9 w-full max-w-28 font-mono"
    />
  ) : (
    <span className="font-mono">{pair.set_point ?? '—'}</span>
  )

  if (layout === 'card') {
    return (
      <div
        className={cn(
          'flex flex-col gap-3 rounded-md border bg-background/60 p-3 text-sm',
          dirty && !saveError && 'border-amber-500/50',
          saveError && 'border-destructive',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono font-semibold">#{pair.pair_no}</div>
          {canEdit && (
            <span className={cn('text-xs', saveError ? 'text-destructive' : 'text-muted-foreground')}>{statusLabel}</span>
          )}
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">原重</span>
          {ladenField}
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">過吉</span>
          {emptyField}
        </label>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">打凍</span>
          {freezeField}
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Set Point</span>
          {setPointField}
        </label>
      </div>
    )
  }

  return (
    <tr className={cn('border-t align-top', dirty && !saveError && 'bg-amber-500/5', saveError && 'bg-destructive/5')}>
      <td className="px-2 py-2 font-mono">{pair.pair_no}</td>
      <td className="px-2 py-2">{canEdit ? ladenField : <span className="font-mono">{pair.laden_container_no ?? '—'}</span>}</td>
      <td className="px-2 py-2">{canEdit ? emptyField : <span className="font-mono">{pair.empty_container_no ?? '—'}</span>}</td>
      <td className="px-2 py-2">{freezeField}</td>
      <td className="px-2 py-2">{setPointField}</td>
      {canEdit && (
        <td className="px-2 py-2">
          <span className={cn('text-xs', saveError ? 'text-destructive' : 'text-muted-foreground')}>{statusLabel}</span>
        </td>
      )}
    </tr>
  )
}
