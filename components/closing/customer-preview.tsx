'use client'

import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { CustomerSheetTable } from '@/components/closing/customer-sheet'
import { InterimFillGateProvider } from '@/components/closing/interim-fill-gate'
import { InterimSheetActions } from '@/components/closing/interim-sheet-actions'
import { Button } from '@/components/ui/button'
import type { CustomerSheet } from '@/lib/closing'
import {
  applyCustomerSheetAsOf,
  asOfHint,
  missingReadingsUpToAsOf,
  slotsUpToAsOf,
} from '@/lib/customer-sheet-asof'
import { cn } from '@/lib/utils'

export function CustomerPreviewList({
  yard,
  date,
  customers,
  slots,
  asOf,
  closed,
  canSend,
  canFill,
  missingReadings,
}: {
  yard: string
  date: string
  customers: CustomerSheet[]
  slots: { key: string; label: string | null }[]
  asOf: string | null
  closed: boolean
  canSend: boolean
  canFill: boolean
  missingReadings: { container_no: string; customer: string; slot: string }[]
}) {
  const [interim, setInterim] = useState(Boolean(asOf) && !closed)
  const showInterim = Boolean(asOf) && !closed && interim
  const visibleSlots = showInterim && asOf ? slotsUpToAsOf(slots, asOf) : slots
  const missingNow = asOf ? missingReadingsUpToAsOf(missingReadings, asOf) : []

  const list = (
    <div className="flex flex-col gap-3">
      {asOf && !closed && (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant={showInterim ? 'default' : 'outline'} onClick={() => setInterim(true)}>
            {asOfHint(asOf)}
          </Button>
          <Button type="button" size="sm" variant={!showInterim ? 'default' : 'outline'} onClick={() => setInterim(false)}>
            全日
          </Button>
          {showInterim && missingNow.length > 0 && (
            <p className="text-sm text-muted-foreground">截至而家仍欠 {missingNow.length} 格溫度。</p>
          )}
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {customers.map((c) => (
          <li key={c.id}>
            <CustomerPreviewItem
              yard={yard}
              date={date}
              customer={c}
              slots={slots}
              visibleSlots={visibleSlots}
              asOf={showInterim ? asOf : null}
              canSend={canSend}
              missingCount={missingNow.filter((item) => item.customer === c.name).length}
            />
          </li>
        ))}
      </ul>
    </div>
  )

  if (!asOf || closed) return list
  return (
    <InterimFillGateProvider yard={yard} date={date} canFill={canFill}>
      {list}
    </InterimFillGateProvider>
  )
}

function CustomerPreviewItem({
  yard,
  date,
  customer,
  slots,
  visibleSlots,
  asOf,
  canSend,
  missingCount,
}: {
  yard: string
  date: string
  customer: CustomerSheet
  slots: { key: string; label: string | null }[]
  visibleSlots: { key: string; label: string | null }[]
  asOf: string | null
  canSend: boolean
  missingCount: number
}) {
  const [open, setOpen] = useState(false)
  const count = customer.rows.length
  const preview = useMemo(() => {
    if (!asOf) return customer
    const cut = applyCustomerSheetAsOf(
      slots.map((slot) => ({ key: slot.key, label: slot.label || slot.key })),
      customer.rows.map((row) => ({
        ...row,
        readings: row.cells,
      })),
      asOf,
    )
    return {
      ...customer,
      rows: cut.rows.map((row) => ({
        ...row,
        cells: row.readings as CustomerSheet['rows'][number]['cells'],
      })),
    }
  }, [asOf, customer, slots])

  return (
    <div className="rounded-md border bg-card">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="font-medium">
          {customer.name}
          <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{count} 櫃</span>
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t px-2 pb-3 pt-1 sm:px-3">
          {asOf && (
            <InterimSheetActions
              yard={yard}
              date={date}
              customerId={customer.id}
              customerName={customer.name}
              asOf={asOf}
              canSend={canSend}
              missingCount={missingCount}
            />
          )}
          <CustomerSheetTable customer={preview} slots={visibleSlots} compact />
        </div>
      )}
    </div>
  )
}
