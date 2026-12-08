'use client'

import { useCallback, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CustomerForm, type Customer } from '@/components/customers/customer-form'

export function CustomerRow({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-medium">{customer.name}</span>
          <span className="truncate font-mono text-xs text-muted-foreground">{customer.short_code}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {customer.is_vip && <Badge>VIP{customer.vip_order ? ` ${customer.vip_order}` : ''}</Badge>}
          {customer.print_customer_sheet && <Badge variant="secondary">客戶表</Badge>}
          {customer.print_transfer_sheet && <Badge variant="outline">過貨電郵</Badge>}
          {customer.po_required && <Badge variant="outline">P.O</Badge>}
          {customer.instant_freeze_stop && <Badge variant="outline">即時停凍</Badge>}
          {!customer.is_active && <Badge variant="destructive">已停用</Badge>}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls={`cust-${customer.id}`}
          >
            {open ? '收起' : '編輯'}
          </Button>
        </div>
      </div>
      {open && (
        <div id={`cust-${customer.id}`} className="border-t p-4">
          <CustomerForm key={JSON.stringify(customer)} customer={customer} onDone={close} />
        </div>
      )}
    </div>
  )
}
