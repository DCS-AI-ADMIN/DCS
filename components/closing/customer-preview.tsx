'use client'

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { CustomerSheetTable } from '@/components/closing/customer-sheet'
import type { CustomerSheet } from '@/lib/closing'
import { cn } from '@/lib/utils'

export function CustomerPreviewList({
  customers,
  slots,
}: {
  customers: CustomerSheet[]
  slots: { key: string; label: string | null }[]
}) {
  return (
    <ul className="flex flex-col gap-2">
      {customers.map((c) => (
        <li key={c.id}>
          <CustomerPreviewItem customer={c} slots={slots} />
        </li>
      ))}
    </ul>
  )
}

function CustomerPreviewItem({
  customer,
  slots,
}: {
  customer: CustomerSheet
  slots: { key: string; label: string | null }[]
}) {
  const [open, setOpen] = useState(false)
  const count = customer.rows.length

  return (
    <div className="rounded-md border bg-card">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="font-medium">
          {customer.shortCode || customer.name}
          <span className="ml-2 text-sm font-normal text-muted-foreground">{customer.name}</span>
          <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{count} 櫃</span>
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="border-t px-2 pb-3 pt-1 sm:px-3">
          <CustomerSheetTable customer={customer} slots={slots} compact />
        </div>
      )}
    </div>
  )
}
