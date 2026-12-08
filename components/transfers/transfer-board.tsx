'use client'

import Link from 'next/link'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { ChevronDown, CircleAlert, Minus, Plus, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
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
import {
  adjustTransferQuantity,
  cancelTransfer,
  cloneTransferTemplate,
  cloneTransfersFromDate,
  confirmTransfer,
  confirmTransfersBatch,
  createDraftTransfer,
  revertTransfer,
  saveTransferPair,
  voidTransfer,
} from '@/app/(app)/[yard]/transfers/actions'
import { CONTAINER_NO_HINT, isValidContainerNo, normalizeContainerNo } from '@/lib/container-no'
import { addDays } from '@/lib/dates'
import { NEW_CUSTOMER, type CustomerOption } from '@/lib/fridge-types'
import { sanitizeTemp } from '@/lib/temp-input'
import { SheetEmpty } from '@/components/sheet/sheet-empty'
import { TransferPreviewButton } from '@/components/transfers/transfer-preview-button'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  FREEZE_LABELS,
  STATUS_LABELS,
  sortTransfersForBoard,
  type CargoTransfer,
  type FreezeOption,
  type LadenCandidate,
  type TransferContainerType,
  type TransferDateMode,
  type TransferPair,
} from '@/lib/transfer-types'
import { cn } from '@/lib/utils'

function filledContainerInvalid(raw: string | null | undefined) {
  const value = normalizeContainerNo(raw ?? '')
  if (!value) return false
  return !isValidContainerNo(value)
}

function pairBlockers(pair: TransferPair, steel: boolean) {
  const issues: string[] = []
  const hasLaden = Boolean(pair.laden_fridge_log_id) || Boolean(pair.laden_container_no?.trim())
  if (!hasLaden) issues.push('未填原重')
  else if (!pair.laden_fridge_log_id && filledContainerInvalid(pair.laden_container_no)) issues.push('原重櫃號錯誤')
  if (!pair.empty_container_no?.trim()) issues.push('未填過吉')
  else if (filledContainerInvalid(pair.empty_container_no)) issues.push('過吉櫃號錯誤')
  if (!steel && !pair.freeze_choice) issues.push('未揀打凍')
  return issues
}

function focusInput(selector: string) {
  const el = document.querySelector<HTMLInputElement>(selector)
  if (!el || el.disabled || el.readOnly) return false
  el.focus()
  el.select()
  return true
}

function focusEmptyForPair(pairId: string) {
  return focusInput(`input[data-transfer-empty="${pairId}"]:not(:disabled)`)
}

function focusNextEmptyPair(from: HTMLInputElement) {
  const nodes = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[data-transfer-empty]:not(:disabled):not([readonly])'),
  )
  const index = nodes.indexOf(from)
  const next = index >= 0 ? nodes[index + 1] : null
  if (!next) return false
  next.focus()
  next.select()
  return true
}

function focusNextLadenAfter(pairId: string) {
  const nodes = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[data-transfer-laden]:not(:disabled):not([readonly])'),
  )
  const current = nodes.findIndex((n) => n.dataset.transferLaden === pairId)
  const next = current >= 0 ? nodes[current + 1] : null
  if (!next) return false
  next.focus()
  next.select()
  return true
}

function Choice({
  active,
  onClick,
  children,
  className,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
  className?: string
}) {
  return (
    <Button
      type="button"
      variant={active ? 'default' : 'outline'}
      aria-pressed={active}
      onClick={onClick}
      className={cn('h-9 min-w-16 flex-1 px-3', className)}
    >
      {children}
    </Button>
  )
}

/** Prefer this customer’s on-yard boxes, but keep other unused boxes searchable. */
function pairLadenOptions(
  pair: CargoTransfer['pairs'][number],
  available: LadenCandidate[],
  all: LadenCandidate[],
  customerId: string | null,
) {
  const preferred = available.filter((c) => !customerId || c.customer_id === customerId)
  const others = available.filter((c) => customerId && c.customer_id !== customerId)
  const selectedId = pair.laden_fridge_log_id
  const selectedExtra =
    selectedId && !available.some((c) => c.id === selectedId)
      ? all.filter((c) => c.id === selectedId)
      : []
  return [...preferred, ...others, ...selectedExtra].filter(
    (c, i, arr) => arr.findIndex((x) => x.id === c.id) === i,
  )
}

export function TransferBoard({
  yard,
  date,
  canEdit,
  transfers,
  customers,
  ladenCandidates,
  sheetStatus = null,
}: {
  yard: string
  date: string
  canEdit: boolean
  transfers: CargoTransfer[]
  customers: CustomerOption[]
  ladenCandidates: LadenCandidate[]
  sheetStatus?: 'open' | 'closed' | null
}) {
  const needsOpenDay = sheetStatus !== 'open'
  const hasFridgeLinkedDraft = transfers.some(
    (t) => t.status === 'draft' && t.container_type === 'reefer' && t.date_mode !== 'before',
  )
  const [localLadenByPair, setLocalLadenByPair] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const t of transfers) {
      for (const p of t.pairs) {
        if (p.laden_fridge_log_id) init[p.id] = p.laden_fridge_log_id
      }
    }
    return init
  })

  useEffect(() => {
    setLocalLadenByPair((prev) => {
      const next = { ...prev }
      for (const t of transfers) {
        for (const p of t.pairs) {
          if (p.laden_fridge_log_id) next[p.id] = p.laden_fridge_log_id
          else if (!(p.id in next)) next[p.id] = ''
        }
      }
      return next
    })
  }, [transfers])

  const usedLadenIds = useMemo(() => {
    const used = new Set<string>()
    for (const id of Object.values(localLadenByPair)) if (id) used.add(id)
    return used
  }, [localLadenByPair])

  const availableLaden = useMemo(
    () => ladenCandidates.filter((c) => !usedLadenIds.has(c.id)),
    [ladenCandidates, usedLadenIds],
  )

  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'confirmed'>('all')
  const [typeFilter, setTypeFilter] = useState<'all' | TransferContainerType>('all')
  const [customerFilter, setCustomerFilter] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [confirmedOpen, setConfirmedOpen] = useState(false)

  const customerNames = useMemo(() => {
    const names = [...new Set(transfers.map((t) => t.customer_name))]
    return names.sort((a, b) => a.localeCompare(b, 'zh-Hant'))
  }, [transfers])

  const orderedTransfers = useMemo(() => {
    const filtered = transfers.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false
      if (typeFilter !== 'all' && t.container_type !== typeFilter) return false
      if (customerFilter !== 'all' && t.customer_name !== customerFilter) return false
      return true
    })
    return sortTransfersForBoard(filtered)
  }, [transfers, statusFilter, typeFilter, customerFilter])

  const draftTransfers = useMemo(
    () => orderedTransfers.filter((t) => t.status === 'draft'),
    [orderedTransfers],
  )
  const confirmedTransfers = useMemo(
    () => orderedTransfers.filter((t) => t.status === 'confirmed'),
    [orderedTransfers],
  )
  const [batchPending, startBatch] = useTransition()

  const readyDraftIds = useMemo(() => {
    return draftTransfers
      .filter((t) => {
        const linkFridge = t.container_type === 'reefer' && t.date_mode !== 'before'
        if (linkFridge && sheetStatus !== 'open') return false
        return t.pairs.every((p) => pairBlockers(p, t.container_type === 'steel').length === 0)
      })
      .map((t) => t.transfer_id)
  }, [draftTransfers, sheetStatus])

  function renderCard(t: CargoTransfer) {
    return (
      <TransferCard
        yard={yard}
        date={date}
        transfer={t}
        canEdit={canEdit && t.status === 'draft'}
        canManageConfirmed={canEdit && t.status === 'confirmed'}
        ladenCandidates={availableLaden}
        allLadenCandidates={ladenCandidates}
        localLadenByPair={localLadenByPair}
        onLadenChange={(pairId, ladenId) => setLocalLadenByPair((prev) => ({ ...prev, [pairId]: ladenId }))}
        sheetOpen={sheetStatus === 'open'}
      />
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {canEdit && needsOpenDay && hasFridgeLinkedDraft && (
        <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm lg:flex-row lg:items-center lg:justify-between">
          <p className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              呢日雪櫃表未開日。雪櫃連動過貨（雪櫃＋非「之前」）確認時會失敗，請先開日。
            </span>
          </p>
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/${yard}/fridge?date=${date}`} />}>
            去雪櫃表開日
          </Button>
        </div>
      )}
      {canEdit && needsOpenDay && !hasFridgeLinkedDraft && (
        <p className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">
          提示：若要用雪櫃連動（雪櫃＋今日／之後），請先喺{' '}
          <Link href={`/${yard}/fridge?date=${date}`} className="font-medium text-primary underline underline-offset-4">
            雪櫃表開日
          </Link>
          。
        </p>
      )}
      {canEdit && (
        <CreateTransferForm
          yard={yard}
          date={date}
          customers={customers}
          lastTransferId={
            transfers.length
              ? [...transfers].sort((a, b) => b.transfer_no - a.transfer_no)[0]!.transfer_id
              : null
          }
        />
      )}

      {transfers.length > 0 && (
        <div className="rounded-lg border bg-card">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <span className="font-semibold">篩選</span>
            <span className="flex items-center gap-2 text-xs text-muted-foreground">
              {!filterOpen &&
                (statusFilter !== 'all' || typeFilter !== 'all' || customerFilter !== 'all') && (
                  <span>
                    顯示 {orderedTransfers.length}／{transfers.length}
                  </span>
                )}
              <ChevronDown
                className={cn('size-4 transition-transform', filterOpen && 'rotate-180')}
                aria-hidden="true"
              />
            </span>
          </button>
          {filterOpen && (
            <div className="flex flex-wrap items-end gap-3 border-t px-3 py-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="tf-filter-status" className="text-xs text-muted-foreground">
                  狀態
                </Label>
                <select
                  id="tf-filter-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  <option value="all">全部</option>
                  <option value="draft">草稿</option>
                  <option value="confirmed">已確認</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="tf-filter-type" className="text-xs text-muted-foreground">
                  櫃型
                </Label>
                <select
                  id="tf-filter-type"
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  <option value="all">全部</option>
                  <option value="reefer">雪櫃</option>
                  <option value="steel">鐵櫃</option>
                </select>
              </div>
              <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                <Label htmlFor="tf-filter-customer" className="text-xs text-muted-foreground">
                  客戶
                </Label>
                <select
                  id="tf-filter-customer"
                  value={customerFilter}
                  onChange={(e) => setCustomerFilter(e.target.value)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  <option value="all">全部客戶</option>
                  {customerNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="pb-2 text-xs text-muted-foreground">
                顯示 {orderedTransfers.length}／{transfers.length}
              </p>
            </div>
          )}
        </div>
      )}

      {transfers.length === 0 ? (
        <SheetEmpty>呢日未有過貨表。</SheetEmpty>
      ) : orderedTransfers.length === 0 ? (
        <SheetEmpty>冇符合篩選嘅過貨表。</SheetEmpty>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            草稿可隨時改／再儲存；齊料先正式確認。已確認若要改，用「撤回修改」變返草稿。
          </p>
          {draftTransfers.length > 0 && (
            <div className="flex flex-col gap-3">
              {canEdit && readyDraftIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-muted-foreground">
                    有 {readyDraftIds.length} 張草稿已齊料，可一次確認
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    disabled={batchPending}
                    onClick={() =>
                      startBatch(async () => {
                        const result = await confirmTransfersBatch(yard, readyDraftIds)
                        if (result.error) toast.error(result.error)
                        else toast.success(result.ok)
                      })
                    }
                  >
                    {batchPending ? '批次確認中…' : `批次確認（${readyDraftIds.length}）`}
                  </Button>
                </div>
              )}
              <ul className="flex flex-col gap-4">
                {draftTransfers.map((t) => (
                  <li key={t.transfer_id}>{renderCard(t)}</li>
                ))}
              </ul>
            </div>
          )}

          {confirmedTransfers.length > 0 && (
            <section className="rounded-lg border bg-muted/20">
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm"
                aria-expanded={confirmedOpen || statusFilter === 'confirmed'}
                onClick={() => setConfirmedOpen((v) => !v)}
              >
                <span className="font-medium">已確認（{confirmedTransfers.length}）</span>
                <ChevronDown
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    (confirmedOpen || statusFilter === 'confirmed') && 'rotate-180',
                  )}
                  aria-hidden="true"
                />
              </button>
              {(confirmedOpen || statusFilter === 'confirmed') && (
                <ul className="flex flex-col gap-3 border-t px-3 py-3">
                  {confirmedTransfers.map((t) => (
                    <li key={t.transfer_id}>{renderCard(t)}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  )
}

function CreateTransferForm({
  yard,
  date,
  customers,
  lastTransferId,
}: {
  yard: string
  date: string
  customers: CustomerOption[]
  lastTransferId: string | null
}) {
  const [pending, start] = useTransition()
  const [customerId, setCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [dateMode, setDateMode] = useState<TransferDateMode>('today')
  const [containerType, setContainerType] = useState<TransferContainerType | null>(null)
  const [quantity, setQuantity] = useState(1)
  const yesterday = addDays(date, -1)

  return (
    <form
      className="rounded-lg border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (containerType !== 'reefer' && containerType !== 'steel') {
          toast.error('請先揀櫃型（雪櫃或鐵櫃）。')
          return
        }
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
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">新增過貨表</h2>
          <p className="text-sm text-muted-foreground">
            先「建立草稿」入列表（未齊櫃都得），填完先「正式確認」；確認後仍可撤回再改。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending || !lastTransferId}
            title={lastTransferId ? '複製本頁最新一張嘅客戶／櫃型／對數' : '未有可複製紀錄'}
            onClick={() => {
              if (!lastTransferId) return
              start(async () => {
                const result = await cloneTransferTemplate({
                  yard,
                  date,
                  sourceTransferId: lastTransferId,
                })
                if (result.error) toast.error(result.error)
                else toast.success(result.ok)
              })
            }}
          >
            複製上一張
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            title={`帶入 ${yesterday} 已確認過貨為草稿`}
            onClick={() =>
              start(async () => {
                const result = await cloneTransfersFromDate({ yard, date, fromDate: yesterday })
                if (result.error) toast.error(result.error)
                else toast.success(result.ok)
              })
            }
          >
            帶入昨日
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 items-end gap-4 xl:grid-cols-[auto_auto_minmax(14rem,1.4fr)_7rem_auto]">
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="text-sm font-medium">日期模式</legend>
          <div className="flex gap-1.5">
            {(Object.keys(DATE_MODE_LABELS) as TransferDateMode[]).map((mode) => (
              <Choice key={mode} active={dateMode === mode} onClick={() => setDateMode(mode)}>
                {DATE_MODE_LABELS[mode]}
              </Choice>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="text-sm font-medium">
            櫃型<span className="text-destructive" aria-hidden="true">*</span>
          </legend>
          <div className="flex gap-1.5" role="group" aria-label="櫃型">
            {(Object.keys(CONTAINER_TYPE_LABELS) as TransferContainerType[]).map((type) => (
              <Choice key={type} active={containerType === type} onClick={() => setContainerType(type)}>
                {CONTAINER_TYPE_LABELS[type]}
              </Choice>
            ))}
          </div>
        </fieldset>

        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="tf-customer">客戶</Label>
          <select
            id="tf-customer"
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
            required
          >
            <option value="" disabled>
              請揀客戶
            </option>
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
              className="h-9"
            />
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="tf-qty">數量（對數）</Label>
          <Input
            id="tf-qty"
            type="number"
            min={1}
            max={999}
            value={quantity}
            onChange={(e) => setQuantity(Number(e.target.value) || 1)}
            className="h-9"
          />
        </div>

        <div className="flex flex-col gap-2">
          <span className="hidden text-sm font-medium xl:block xl:invisible" aria-hidden="true">
            動作
          </span>
          <Button type="submit" disabled={pending} className="h-9 w-full xl:w-auto xl:min-w-28">
            {pending ? '建立中…' : '建立草稿'}
          </Button>
        </div>
      </div>

      {!containerType ? (
        <p className="mt-3 text-xs text-muted-foreground">建立草稿前要揀櫃型（雪櫃或鐵櫃）。</p>
      ) : containerType === 'reefer' && dateMode !== 'before' ? (
        <p className="mt-3 text-xs text-muted-foreground">
          雪櫃＋非「之前」會連動雪櫃表：原重 08:00 停凍離場，打凍過吉會匯入。
        </p>
      ) : null}
    </form>
  )
}

function TransferCard({
  yard,
  date,
  transfer,
  canEdit,
  canManageConfirmed = false,
  ladenCandidates,
  allLadenCandidates,
  localLadenByPair,
  onLadenChange,
  sheetOpen,
}: {
  yard: string
  date: string
  transfer: CargoTransfer
  canEdit: boolean
  canManageConfirmed?: boolean
  ladenCandidates: LadenCandidate[]
  allLadenCandidates: LadenCandidate[]
  localLadenByPair: Record<string, string>
  onLadenChange: (pairId: string, ladenId: string) => void
  sheetOpen: boolean
}) {
  const [pending, start] = useTransition()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [voidOpen, setVoidOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [blockersOpen, setBlockersOpen] = useState(false)
  const [qtyDraft, setQtyDraft] = useState(String(transfer.quantity))
  const cardRef = useRef<HTMLElement>(null)
  useEffect(() => {
    setQtyDraft(String(transfer.quantity))
  }, [transfer.quantity])
  const linkFridge = transfer.container_type === 'reefer' && transfer.date_mode !== 'before'
  const steel = transfer.container_type === 'steel'
  const blockers = transfer.pairs.flatMap((p) =>
    pairBlockers(p, steel).map((issue) => `第 ${p.pair_no} 對：${issue}`),
  )
  if (linkFridge && !sheetOpen) blockers.unshift('雪櫃表未開日，確認會失敗')
  const canConfirm = blockers.length === 0

  function flushAndSaveDraft() {
    window.dispatchEvent(new Event('dcs-transfer-flush'))
    start(async () => {
      await new Promise((r) => window.setTimeout(r, 450))
      toast.success('已儲存草稿', {
        description: canConfirm ? '資料已齊，可以正式確認。' : '未齊櫃都得，稍後返嚟繼續改。',
      })
    })
  }

  function runConfirm() {
    start(async () => {
      const result = await confirmTransfer(yard, transfer.transfer_id)
      if (result.error) toast.error(result.error)
      else {
        toast.success(result.ok)
        setConfirmOpen(false)
      }
    })
  }

  function commitQuantity(raw: string) {
    const next = Math.floor(Number(raw))
    if (!Number.isFinite(next) || next < 1 || next > 999) {
      setQtyDraft(String(transfer.quantity))
      toast.error('數量要喺 1 至 999')
      return
    }
    if (next === transfer.quantity) {
      setQtyDraft(String(transfer.quantity))
      return
    }
    start(async () => {
      const result = await adjustTransferQuantity(yard, transfer.transfer_id, next)
      if (result.error) {
        setQtyDraft(String(transfer.quantity))
        toast.error(result.error)
      } else toast.success(result.ok)
    })
  }

  return (
    <article ref={cardRef} className="rounded-lg border bg-card">
      <header className="flex flex-col gap-3 rounded-t-lg border-b bg-muted/20 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h3 className="font-semibold tracking-tight">
            <span className="font-mono text-muted-foreground">#{transfer.transfer_no}</span>
            <span className="mx-2 text-muted-foreground/60">·</span>
            {transfer.customer_name}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={transfer.status === 'confirmed' ? 'default' : 'outline'}>
              {STATUS_LABELS[transfer.status]}
            </Badge>
            <Badge variant="outline">{DATE_MODE_LABELS[transfer.date_mode]}</Badge>
            <Badge variant="secondary">{CONTAINER_TYPE_LABELS[transfer.container_type]}</Badge>
            {canEdit ? (
              <div className="inline-flex items-center gap-1 rounded-md border bg-background px-1 py-0.5">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={pending || transfer.quantity <= 1}
                  aria-label="減少一對"
                  onClick={() => commitQuantity(String(transfer.quantity - 1))}
                >
                  <Minus className="size-3.5" aria-hidden="true" />
                </Button>
                <div className="flex items-center gap-0.5">
                  <Input
                    type="number"
                    min={1}
                    max={999}
                    value={qtyDraft}
                    disabled={pending}
                    aria-label="對數"
                    className="h-7 w-12 border-0 bg-transparent px-1 text-center text-sm tabular-nums shadow-none focus-visible:ring-0"
                    onChange={(e) => setQtyDraft(e.target.value)}
                    onBlur={() => commitQuantity(qtyDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitQuantity(qtyDraft)
                        e.currentTarget.blur()
                      }
                    }}
                  />
                  <span className="pr-1 text-sm text-muted-foreground">對</span>
                </div>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={pending || transfer.quantity >= 999}
                  aria-label="加多一對"
                  onClick={() => commitQuantity(String(transfer.quantity + 1))}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : (
              <span className="text-sm text-muted-foreground">{transfer.quantity} 對</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <TransferPreviewButton
            yard={yard}
            date={date}
            transferId={transfer.transfer_id}
            label={`#${transfer.transfer_no} · ${transfer.customer_name}`}
            disabled={pending}
          />
          {canEdit && (
            <>
              <Button type="button" variant="secondary" disabled={pending} onClick={flushAndSaveDraft}>
                儲存草稿
              </Button>
              <Button
                type="button"
                disabled={pending || !canConfirm}
                title={
                  !canConfirm
                    ? `未齊料，唔可以正式確認：${blockers.join('；')}`
                    : '資料已齊，正式確認過貨'
                }
                onClick={() => {
                  if (cardRef.current?.querySelector('[aria-invalid="true"]')) {
                    toast.error('櫃號錯誤，未儲存，請先改正確')
                    return
                  }
                  if (!canConfirm) {
                    toast.error(blockers[0] ?? '資料未齊，請先填完或儲存草稿稍後再改')
                    return
                  }
                  setConfirmOpen(true)
                }}
              >
                正式確認
              </Button>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setCancelOpen(true)}>
                刪除草稿
              </Button>
            </>
          )}
          {canManageConfirmed && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                title="變返草稿後可再改櫃號／對數"
                onClick={() =>
                  start(async () => {
                    const result = await revertTransfer(yard, transfer.transfer_id)
                    if (result.error) toast.error(result.error)
                    else toast.success(result.ok ?? '已撤回，可繼續修改')
                  })
                }
              >
                撤回修改
              </Button>
              <Button type="button" variant="destructive" disabled={pending} onClick={() => setVoidOpen(true)}>
                作廢
              </Button>
            </>
          )}
        </div>
      </header>

      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>刪除呢份草稿？</DialogTitle>
            <DialogDescription>
              會永久刪除，唔留底。若只係未齊櫃，請用「儲存草稿」保留，稍後再改。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setCancelOpen(false)}>
              返回
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await cancelTransfer(yard, transfer.transfer_id)
                  if (result.error) toast.error(result.error)
                  else {
                    toast.success(result.ok)
                    setCancelOpen(false)
                  }
                })
              }
            >
              {pending ? '刪除中…' : '確定刪除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidOpen} onOpenChange={setVoidOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>作廢已確認過貨？</DialogTitle>
            <DialogDescription>
              會嘗試回滾雪櫃連動（適用時），然後刪除此過貨紀錄。若過吉已有讀數或再離場，會失敗。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setVoidOpen(false)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await voidTransfer(yard, transfer.transfer_id)
                  if (result.error) toast.error(result.error)
                  else {
                    toast.success(result.ok)
                    setVoidOpen(false)
                  }
                })
              }
            >
              {pending ? '處理中…' : '確定作廢'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>正式確認過貨</DialogTitle>
            <DialogDescription>
              請確認以下資料齊全無遺留。確認後會連動雪櫃（適用時）；若要再改，用「撤回修改」變返草稿。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted-foreground">客戶</dt>
              <dd className="font-medium">{transfer.customer_name}</dd>
              <dt className="text-muted-foreground">日期模式</dt>
              <dd>{DATE_MODE_LABELS[transfer.date_mode]}</dd>
              <dt className="text-muted-foreground">櫃型</dt>
              <dd>{CONTAINER_TYPE_LABELS[transfer.container_type]}</dd>
              <dt className="text-muted-foreground">對數</dt>
              <dd>{transfer.quantity} 對</dd>
            </dl>
            <div className="overflow-hidden rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/30 text-muted-foreground">
                    <th className="px-2 py-1.5 text-left font-medium">#</th>
                    <th className="px-2 py-1.5 text-left font-medium">原重</th>
                    <th className="px-2 py-1.5 text-left font-medium">過吉</th>
                    {!steel && <th className="px-2 py-1.5 text-left font-medium">打凍</th>}
                  </tr>
                </thead>
                <tbody>
                  {transfer.pairs.map((p) => (
                    <tr key={p.id} className="border-b last:border-b-0">
                      <td className="px-2 py-1.5 font-mono tabular-nums">{p.pair_no}</td>
                      <td className={cn('px-2 py-1.5 font-mono', !p.laden_fridge_log_id && filledContainerInvalid(p.laden_container_no) && 'font-semibold text-destructive')}>
                        {p.laden_container_no ?? '—'}
                      </td>
                      <td className={cn('px-2 py-1.5 font-mono', filledContainerInvalid(p.empty_container_no) && 'font-semibold text-destructive')}>
                        {p.empty_container_no ?? '—'}
                      </td>
                      {!steel && (
                        <td className="px-2 py-1.5">
                          {p.freeze_choice ? FREEZE_LABELS[p.freeze_choice] : '—'}
                          {p.freeze_choice === 'freeze' && p.set_point != null ? ` ${p.set_point}` : ''}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirmOpen(false)}>
              返回修改
            </Button>
            <Button type="button" disabled={pending} onClick={runConfirm}>
              {pending ? '確認中…' : '確定正式確認'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canEdit && blockers.length > 0 && (
        <div className="border-b border-amber-500/30 bg-amber-500/5 text-sm">
          <button
            type="button"
            className="flex w-full items-center gap-2 px-4 py-2 text-left font-medium"
            aria-expanded={blockersOpen}
            onClick={() => setBlockersOpen((v) => !v)}
          >
            <CircleAlert className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              確認前仲欠 {blockers.length} 項
              {!blockersOpen && (
                <span className="ml-2 font-normal text-muted-foreground">· {blockers[0]}</span>
              )}
            </span>
            <ChevronDown
              className={cn('size-4 shrink-0 text-muted-foreground transition-transform', blockersOpen && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
          {blockersOpen && (
            <ul className="list-disc px-4 pb-2 pl-10 text-muted-foreground">
              {blockers.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <ul className="flex flex-col gap-3 p-3 lg:hidden">
        {transfer.pairs.map((pair) => (
          <li key={pair.id}>
            <PairEditor
              yard={yard}
              pair={pair}
              canEdit={canEdit}
              ladenOptions={pairLadenOptions(
                { ...pair, laden_fridge_log_id: localLadenByPair[pair.id] || pair.laden_fridge_log_id },
                ladenCandidates,
                allLadenCandidates,
                transfer.customer_id,
              )}
              linkFridge={linkFridge}
              showFreeze={!steel}
              layout="card"
              onLadenChange={onLadenChange}
            />
          </li>
        ))}
      </ul>

      <div className="hidden lg:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b bg-muted/10 text-muted-foreground">
              <th className="w-14 px-4 py-2.5 text-left font-medium">#</th>
              <th className="min-w-[14rem] px-3 py-2.5 text-left font-medium">原重</th>
              <th className="min-w-[12rem] px-3 py-2.5 text-left font-medium">過吉</th>
              {!steel && <th className="min-w-[10rem] px-3 py-2.5 text-left font-medium">打凍</th>}
              {!steel && <th className="w-36 px-3 py-2.5 text-left font-medium">Set Point</th>}
              {canEdit && <th className="w-24 px-3 py-2.5 text-left font-medium">狀態</th>}
            </tr>
          </thead>
          <tbody>
            {transfer.pairs.map((pair) => (
              <PairEditor
                key={pair.id}
                yard={yard}
                pair={pair}
                canEdit={canEdit}
                ladenOptions={pairLadenOptions(
                  { ...pair, laden_fridge_log_id: localLadenByPair[pair.id] || pair.laden_fridge_log_id },
                  ladenCandidates,
                  allLadenCandidates,
                  transfer.customer_id,
                )}
                linkFridge={linkFridge}
                showFreeze={!steel}
                layout="row"
                onLadenChange={onLadenChange}
              />
            ))}
          </tbody>
        </table>
      </div>
    </article>
  )
}

function digitsOf(value: string) {
  return value.replace(/\D/g, '')
}

function LadenSearchSelect({
  value,
  displayNo = '',
  options,
  disabled,
  pairId,
  onPick,
  onManual,
  invalid = false,
}: {
  value: string
  displayNo?: string
  options: LadenCandidate[]
  disabled: boolean
  pairId: string
  onPick: (id: string) => void
  onManual: (containerNo: string) => void
  invalid?: boolean
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const queryRef = useRef('')
  const suppressBlurCommit = useRef(false)
  const selected = options.find((c) => c.id === value)
  const closedLabel = selected
    ? `${selected.container_no} · ${selected.customer_name}`
    : displayNo
      ? `${displayNo} · 手打`
      : ''
  const q = query.trim().toLowerCase()
  const qDigits = digitsOf(query)
  const filtered = useMemo(() => {
    if (!q && !qDigits) return options
    return options.filter((c) => {
      const no = c.container_no.toLowerCase()
      const name = c.customer_name.toLowerCase()
      return (
        (qDigits && digitsOf(c.container_no).includes(qDigits)) ||
        (q && (no.includes(q) || name.includes(q)))
      )
    })
  }, [options, q, qDigits])
  const manualNo = normalizeContainerNo(query)
  const canUseManual =
    Boolean(manualNo) &&
    !filtered.some((c) => c.container_no === manualNo || digitsOf(c.container_no) === digitsOf(manualNo))

  function setQueryBoth(next: string) {
    queryRef.current = next
    setQuery(next)
  }

  function commitManual(raw: string) {
    const no = normalizeContainerNo(raw)
    if (!no) return // blur with empty query must NOT clear an existing selection
    const hit =
      options.find((c) => c.container_no === no) ||
      options.find((c) => digitsOf(c.container_no) === digitsOf(no))
    if (hit) onPick(hit.id)
    else onManual(no)
  }

  function commitFromMenu(action: () => void) {
    suppressBlurCommit.current = true
    action()
    setOpen(false)
    setQueryBoth('')
  }

  useLayoutEffect(() => {
    if (!open) {
      setMenuPos(null)
      return
    }
    const update = () => {
      const el = wrapRef.current?.querySelector('input')
      const rect = el?.getBoundingClientRect()
      if (!rect) return
      const width = Math.max(rect.width, 288)
      const left = Math.min(rect.left, window.innerWidth - width - 8)
      const maxH = Math.min(384, window.innerHeight * 0.5)
      const spaceBelow = window.innerHeight - rect.bottom - 8
      const openUp = spaceBelow < 180 && rect.top > spaceBelow
      setMenuPos({
        top: openUp ? Math.max(8, rect.top - 4 - Math.min(maxH, rect.top - 8)) : rect.bottom + 4,
        left: Math.max(8, left),
        width,
      })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, filtered.length, canUseManual])

  if (disabled) {
    return (
      <span className="font-mono">
        {selected
          ? `${selected.container_no} · ${selected.customer_name}`
          : displayNo
            ? `${displayNo} · 手打`
            : '—'}
      </span>
    )
  }

  const menu =
    open && menuPos
      ? createPortal(
          <ul
            className="z-[80] max-h-[min(24rem,50vh)] overflow-auto rounded-md border bg-popover p-1 shadow-md"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
            }}
          >
            <li>
              <button
                type="button"
                className="flex w-full rounded px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commitFromMenu(() => onPick(''))}
              >
                清除選擇
              </button>
            </li>
            {canUseManual && (
              <li>
                <button
                  type="button"
                  className="flex w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    commitFromMenu(() => {
                      commitManual(manualNo)
                      requestAnimationFrame(() => focusEmptyForPair(pairId))
                    })
                  }
                >
                  <span className="font-mono">{manualNo}</span>
                  <span className="ml-2 text-muted-foreground">用手打櫃號（唔喺雪櫃表）</span>
                </button>
              </li>
            )}
            {filtered.length === 0 && !canUseManual ? (
              <li className="px-2 py-1.5 text-sm text-muted-foreground">搵唔到；可直接輸入櫃號</li>
            ) : (
              filtered.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={cn(
                      'flex w-full rounded px-2 py-1.5 text-left font-mono text-sm hover:bg-accent',
                      c.id === value && 'bg-accent',
                    )}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      commitFromMenu(() => {
                        onPick(c.id)
                        requestAnimationFrame(() => focusEmptyForPair(pairId))
                      })
                    }
                  >
                    {c.container_no}
                    <span className="ml-2 font-sans text-muted-foreground">{c.customer_name}</span>
                  </button>
                </li>
              ))
            )}
          </ul>,
          document.body,
        )
      : null

  return (
    <div ref={wrapRef} className="relative min-w-44">
      <Input
        value={open || query ? query : closedLabel}
        onChange={(e) => {
          setQueryBoth(normalizeContainerNo(e.target.value))
          setOpen(true)
        }}
        onFocus={() => {
          setOpen(true)
          setQueryBoth(selected?.container_no ?? displayNo ?? '')
        }}
        onBlur={() => {
          window.setTimeout(() => {
            if (suppressBlurCommit.current) {
              suppressBlurCommit.current = false
              setOpen(false)
              setQueryBoth('')
              return
            }
            const raw = queryRef.current.trim()
            if (raw) commitManual(raw)
            setOpen(false)
            setQueryBoth('')
          }, 150)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Escape') {
            setOpen(false)
            setQueryBoth('')
            e.currentTarget.blur()
            return
          }
          if (e.key !== 'Enter') return
          e.preventDefault()
          suppressBlurCommit.current = true
          if (filtered.length === 1) onPick(filtered[0]!.id)
          else commitManual(queryRef.current)
          setOpen(false)
          setQueryBoth('')
          requestAnimationFrame(() => focusEmptyForPair(pairId))
        }}
        placeholder="搜尋／手打櫃號"
        title={invalid ? CONTAINER_NO_HINT : undefined}
        aria-invalid={invalid || undefined}
        className={cn('h-9 font-mono', invalid && 'border-destructive text-destructive')}
        autoComplete="off"
        data-transfer-laden={pairId}
        enterKeyHint="next"
      />
      {menu}
    </div>
  )
}

function PairEditor({
  yard,
  pair,
  canEdit,
  ladenOptions,
  linkFridge,
  showFreeze,
  layout,
  onLadenChange,
}: {
  yard: string
  pair: CargoTransfer['pairs'][number]
  canEdit: boolean
  ladenOptions: LadenCandidate[]
  linkFridge: boolean
  showFreeze: boolean
  layout: 'row' | 'card'
  onLadenChange: (pairId: string, ladenId: string) => void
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
  const seededFreeze = useRef(false)
  const saveGen = useRef(0)
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const next = {
      ladenId: pair.laden_fridge_log_id ?? '',
      ladenNo: pair.laden_container_no ?? '',
      emptyNo: pair.empty_container_no ?? '',
      freeze: (pair.freeze_choice ?? 'freeze') as FreezeOption,
      setPoint: pair.set_point?.toString() ?? '',
    }
    setLadenId(next.ladenId)
    setLadenNo(next.ladenNo)
    setEmptyNo(next.emptyNo)
    setFreeze(next.freeze)
    setSetPoint(next.setPoint)
    saved.current = next
    setSaveError(false)
  }, [
    pair.id,
    pair.laden_fridge_log_id,
    pair.laden_container_no,
    pair.empty_container_no,
    pair.freeze_choice,
    pair.set_point,
  ])

  // UI defaults to 打凍; persist once so confirm checklist / RPC see a real value.
  useEffect(() => {
    if (!showFreeze || !canEdit || pair.freeze_choice != null || seededFreeze.current) return
    seededFreeze.current = true
    persist({ freeze: 'freeze' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once when draft pair lacks freeze_choice
  }, [canEdit, pair.freeze_choice, showFreeze])

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [])

  const persistRef = useRef<(immediate?: boolean) => void>(() => {})
  useEffect(() => {
    const onFlush = () => persistRef.current(true)
    window.addEventListener('dcs-transfer-flush', onFlush)
    return () => window.removeEventListener('dcs-transfer-flush', onFlush)
  }, [])

  const ladenIdRef = useRef(ladenId)
  const ladenNoRef = useRef(ladenNo)
  const emptyNoRef = useRef(emptyNo)
  const freezeRef = useRef(freeze)
  const setPointRef = useRef(setPoint)
  ladenIdRef.current = ladenId
  ladenNoRef.current = ladenNo
  emptyNoRef.current = emptyNo
  freezeRef.current = freeze
  setPointRef.current = setPoint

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
  }, immediate = false) {
    if (!canEdit) return
    // Read from refs so blur/debounce never overwrites a just-picked value with stale render state.
    const snapshot = {
      ladenId: next?.ladenId ?? ladenIdRef.current,
      ladenNo: next?.ladenNo ?? ladenNoRef.current,
      emptyNo: next?.emptyNo ?? emptyNoRef.current,
      freeze: next?.freeze ?? freezeRef.current,
      setPoint: next?.setPoint ?? setPointRef.current,
    }
    const ladenBad = !snapshot.ladenId && filledContainerInvalid(snapshot.ladenNo)
    const emptyBad = filledContainerInvalid(snapshot.emptyNo)
    if (ladenBad || emptyBad) {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      setSaveError(false)
      return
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

    const run = () => {
      const gen = ++saveGen.current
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
        if (gen !== saveGen.current) return
        if (result.error) {
          toast.error(result.error)
          setSaveError(true)
          return
        }
        saved.current = snapshot
        setSaveError(false)
      })
    }

    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    if (immediate) run()
    else debounceTimer.current = setTimeout(run, 300)
  }
  persistRef.current = (immediate = true) => persist(undefined, immediate)

  const ladenInvalid = !ladenId && filledContainerInvalid(ladenNo)
  const emptyInvalid = filledContainerInvalid(emptyNo)
  const numberError = ladenInvalid || emptyInvalid
  const statusLabel = pending
    ? '儲存中…'
    : numberError
      ? '櫃號錯誤'
      : saveError
        ? '儲存失敗'
        : dirty
          ? '未存'
          : '已自動存'

  function pickLaden(id: string) {
    if (!id) {
      ladenIdRef.current = ''
      ladenNoRef.current = ''
      setLadenId('')
      setLadenNo('')
      onLadenChange(pair.id, '')
      persist({ ladenId: '', ladenNo: '' }, true)
      return
    }
    const hit = ladenOptions.find((c) => c.id === id)
    const nextLadenNo = hit?.container_no ?? ''
    const nextSetPoint = hit?.set_point != null && !setPointRef.current ? String(hit.set_point) : setPointRef.current
    ladenIdRef.current = id
    ladenNoRef.current = nextLadenNo
    setLadenId(id)
    setLadenNo(nextLadenNo)
    onLadenChange(pair.id, id)
    if (nextSetPoint !== setPointRef.current) {
      setPointRef.current = nextSetPoint
      setSetPoint(nextSetPoint)
    }
    persist({ ladenId: id, ladenNo: nextLadenNo, setPoint: nextSetPoint }, true)
  }

  function commitManualLaden(containerNo: string) {
    ladenIdRef.current = ''
    ladenNoRef.current = containerNo
    setLadenId('')
    setLadenNo(containerNo)
    onLadenChange(pair.id, '')
    persist({ ladenId: '', ladenNo: containerNo }, true)
  }

  const ladenField = linkFridge ? (
    <LadenSearchSelect
      value={ladenId}
      displayNo={ladenNo}
      options={ladenOptions}
      disabled={!canEdit}
      pairId={pair.id}
      invalid={ladenInvalid}
      onPick={pickLaden}
      onManual={commitManualLaden}
    />
  ) : (
    <Input
      data-transfer-laden={pair.id}
      value={canEdit ? ladenNo : (pair.laden_container_no ?? '')}
      onChange={(e) => setLadenNo(normalizeContainerNo(e.target.value))}
      onBlur={() => persist(undefined, true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
        e.preventDefault()
        persist(undefined, true)
        if (!focusEmptyForPair(pair.id)) e.currentTarget.blur()
      }}
      placeholder="原重櫃號"
      title={ladenInvalid ? CONTAINER_NO_HINT : undefined}
      aria-invalid={ladenInvalid || undefined}
      className={cn('h-9 font-mono', ladenInvalid && 'border-destructive text-destructive')}
      disabled={!canEdit}
      readOnly={!canEdit}
      enterKeyHint="next"
    />
  )

  const emptyField = (
    <Input
      data-transfer-empty={pair.id}
      value={canEdit ? emptyNo : (pair.empty_container_no ?? '')}
      onChange={(e) => setEmptyNo(normalizeContainerNo(e.target.value))}
      onBlur={() => persist(undefined, true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
        e.preventDefault()
        persist(undefined, true)
        if (freeze === 'freeze' && focusInput(`input[data-transfer-setpoint="${pair.id}"]:not(:disabled)`)) return
        if (!focusNextLadenAfter(pair.id) && !focusNextEmptyPair(e.currentTarget)) e.currentTarget.blur()
      }}
      placeholder="過吉櫃號"
      title={emptyInvalid ? CONTAINER_NO_HINT : undefined}
      aria-invalid={emptyInvalid || undefined}
      className={cn('h-9 font-mono', emptyInvalid && 'border-destructive text-destructive')}
      disabled={!canEdit}
      readOnly={!canEdit}
      enterKeyHint="next"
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
            persist({ freeze: opt }, true)
          }}
          className={cn(
            'rounded-md border px-2.5 py-1.5 text-xs',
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
      data-transfer-setpoint={pair.id}
      value={setPoint}
      disabled={freeze !== 'freeze'}
      onChange={(e) => setSetPoint(sanitizeTemp(e.target.value))}
      onBlur={() => persist(undefined, true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter') return
        e.preventDefault()
        persist(undefined, true)
        if (!focusNextLadenAfter(pair.id) && !focusNextEmptyPair(e.currentTarget as unknown as HTMLInputElement)) {
          e.currentTarget.blur()
        }
      }}
      placeholder="可後補"
      className="h-9 w-full max-w-28 font-mono"
      enterKeyHint="next"
    />
  ) : (
    <span className="font-mono">{pair.set_point ?? '—'}</span>
  )

  if (layout === 'card') {
    return (
      <div
        className={cn(
          'flex flex-col gap-3 rounded-md border bg-background/60 p-3 text-sm',
          dirty && !saveError && !numberError && 'border-amber-500/50',
          (saveError || numberError) && 'border-destructive',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono font-semibold">#{pair.pair_no}</div>
          {canEdit && (
            <span className={cn('text-xs', saveError || numberError ? 'text-destructive' : 'text-muted-foreground')}>{statusLabel}</span>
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
        {showFreeze && (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">打凍</span>
              {freezeField}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">Set Point</span>
              {setPointField}
            </label>
          </>
        )}
      </div>
    )
  }

  return (
    <tr className={cn('border-b last:border-b-0 align-middle', dirty && !saveError && !numberError && 'bg-amber-500/5', (saveError || numberError) && 'bg-destructive/5')}>
      <td className="px-4 py-2.5 font-mono tabular-nums text-muted-foreground">{pair.pair_no}</td>
      <td className="px-3 py-2.5">{canEdit ? ladenField : <span className={cn('font-mono', ladenInvalid && 'font-semibold text-destructive')}>{pair.laden_container_no ?? '—'}</span>}</td>
      <td className="px-3 py-2.5">{canEdit ? emptyField : <span className={cn('font-mono', emptyInvalid && 'font-semibold text-destructive')}>{pair.empty_container_no ?? '—'}</span>}</td>
      {showFreeze && <td className="px-3 py-2.5">{freezeField}</td>}
      {showFreeze && <td className="px-3 py-2.5">{setPointField}</td>}
      {canEdit && (
        <td className="px-3 py-2.5">
          <span className={cn('text-xs', saveError || numberError ? 'text-destructive' : 'text-muted-foreground')}>{statusLabel}</span>
        </td>
      )}
    </tr>
  )
}
