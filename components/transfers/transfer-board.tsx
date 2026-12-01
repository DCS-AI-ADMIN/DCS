'use client'

import { useMemo, useState, useTransition } from 'react'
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
        <p className="rounded-lg border border-dashed bg-card p-8 text-sm text-muted-foreground">
          呢日未有過貨表。
        </p>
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
    () =>
      ladenCandidates.filter((c) => !transfer.customer_id || c.customer_id === transfer.customer_id),
    [ladenCandidates, transfer.customer_id],
  )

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

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th className="px-2 py-2 text-left font-medium">#</th>
              <th className="px-2 py-2 text-left font-medium">原重</th>
              <th className="px-2 py-2 text-left font-medium">過吉</th>
              <th className="px-2 py-2 text-left font-medium">打凍</th>
              <th className="px-2 py-2 text-left font-medium">Set Point</th>
              {canEdit && <th className="px-2 py-2 text-left font-medium">儲存</th>}
            </tr>
          </thead>
          <tbody>
            {transfer.pairs.map((pair) => (
              <PairRow
                key={pair.id}
                yard={yard}
                pair={pair}
                canEdit={canEdit}
                ladenOptions={[
                  ...customerLaden,
                  ...(pair.laden_fridge_log_id
                    ? ladenCandidates.filter((c) => c.id === pair.laden_fridge_log_id)
                    : []),
                ].filter((c, i, arr) => arr.findIndex((x) => x.id === c.id) === i)}
                linkFridge={transfer.container_type === 'reefer' && transfer.date_mode !== 'before'}
              />
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

function PairRow({
  yard,
  pair,
  canEdit,
  ladenOptions,
  linkFridge,
}: {
  yard: string
  pair: CargoTransfer['pairs'][number]
  canEdit: boolean
  ladenOptions: LadenCandidate[]
  linkFridge: boolean
}) {
  const [pending, start] = useTransition()
  const [ladenId, setLadenId] = useState(pair.laden_fridge_log_id ?? '')
  const [ladenNo, setLadenNo] = useState(pair.laden_container_no ?? '')
  const [emptyNo, setEmptyNo] = useState(pair.empty_container_no ?? '')
  const [freeze, setFreeze] = useState<FreezeOption>(pair.freeze_choice ?? 'freeze')
  const [setPoint, setSetPoint] = useState(pair.set_point?.toString() ?? '')

  if (!canEdit) {
    return (
      <tr className="border-t">
        <td className="px-2 py-2 font-mono">{pair.pair_no}</td>
        <td className="px-2 py-2 font-mono">{pair.laden_container_no ?? '—'}</td>
        <td className="px-2 py-2 font-mono">{pair.empty_container_no ?? '—'}</td>
        <td className="px-2 py-2">{pair.freeze_choice ? FREEZE_LABELS[pair.freeze_choice] : '—'}</td>
        <td className="px-2 py-2 font-mono">{pair.set_point ?? '—'}</td>
      </tr>
    )
  }

  return (
    <tr className="border-t align-top">
      <td className="px-2 py-2 font-mono">{pair.pair_no}</td>
      <td className="px-2 py-2">
        {linkFridge ? (
          <select
            value={ladenId}
            onChange={(e) => {
              const id = e.target.value
              setLadenId(id)
              const hit = ladenOptions.find((c) => c.id === id)
              setLadenNo(hit?.container_no ?? '')
              if (hit?.set_point != null && !setPoint) setSetPoint(String(hit.set_point))
            }}
            className="h-9 w-full min-w-40 rounded-md border bg-background px-2 text-sm"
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
            value={ladenNo}
            onChange={(e) => setLadenNo(e.target.value.toUpperCase())}
            placeholder="原重櫃號"
            className="h-9 font-mono"
          />
        )}
      </td>
      <td className="px-2 py-2">
        <Input
          value={emptyNo}
          onChange={(e) => setEmptyNo(e.target.value.toUpperCase())}
          placeholder="過吉櫃號"
          className="h-9 font-mono"
        />
      </td>
      <td className="px-2 py-2">
        <div className="flex gap-1">
          {(Object.keys(FREEZE_LABELS) as FreezeOption[]).map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setFreeze(opt)}
              className={cn(
                'rounded-md border px-2 py-1.5 text-xs',
                freeze === opt ? 'bg-primary text-primary-foreground' : 'bg-background',
              )}
            >
              {FREEZE_LABELS[opt]}
            </button>
          ))}
        </div>
      </td>
      <td className="px-2 py-2">
        <Input
          value={setPoint}
          disabled={freeze !== 'freeze'}
          onChange={(e) => setSetPoint(sanitizeTemp(e.target.value))}
          placeholder="可後補"
          className="h-9 w-24 font-mono"
        />
      </td>
      <td className="px-2 py-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const sp = setPoint.trim() === '' ? null : Number(setPoint)
              const result = await saveTransferPair({
                yard,
                pairId: pair.id,
                ladenFridgeLogId: ladenId || null,
                ladenContainerNo: ladenNo || null,
                emptyContainerNo: emptyNo,
                freezeChoice: freeze,
                setPoint: Number.isFinite(sp as number) ? (sp as number) : null,
              })
              if (result.error) toast.error(result.error)
              else toast.success(result.ok)
            })
          }
        >
          儲存
        </Button>
      </td>
    </tr>
  )
}
