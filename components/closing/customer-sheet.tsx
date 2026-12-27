import { Badge } from '@/components/ui/badge'
import type { CustomerCell, CustomerSheet } from '@/lib/closing'
import { cn } from '@/lib/utils'

export function CustomerSheetTable({
  customer,
  slots,
  compact = false,
}: {
  customer: CustomerSheet
  slots: { key: string; label: string | null }[]
  compact?: boolean
}) {
  const headingId = `cust-${customer.id}`
  return (
    <div className={cn('flex flex-col gap-2', !compact && 'rounded-md border bg-card')}>
      {!compact && (
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <h3 id={headingId} className="flex items-center gap-2 font-semibold">
            {customer.name}
            {customer.shortCode && <span className="font-mono text-xs text-muted-foreground">{customer.shortCode}</span>}
          </h3>
          <div className="flex items-center gap-2">
            {!customer.printSheet && <Badge variant="outline">唔使印</Badge>}
            <span className="text-sm text-muted-foreground">{customer.rows.length} 隻</span>
          </div>
        </div>
      )}
      {compact && !customer.printSheet && (
        <p className="px-2 text-xs text-muted-foreground">
          <Badge variant="outline">唔使印</Badge>
        </p>
      )}
      <div className="overflow-x-auto">
        <table aria-label={customer.name} className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="sticky left-0 bg-card px-4 py-2 text-left font-medium">
                櫃號
              </th>
              {slots.map((s) => (
                <th key={s.key} scope="col" className="px-2 py-2 text-center font-mono font-medium tabular-nums">
                  {s.label || s.key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {customer.rows.map((r) => (
              <tr key={r.id} className="border-t">
                <th scope="row" className="sticky left-0 bg-card px-4 py-2 text-left font-mono font-semibold">
                  {r.containerNo}
                </th>
                {slots.map((s) => (
                  <td key={s.key} className="px-1 py-1.5 text-center">
                    <Cell cell={r.cells[s.key]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Cell({ cell }: { cell: CustomerCell | undefined }) {
  if (!cell || cell.source === 'blank') return <span className="sr-only">空</span>
  if (cell.source === 'no_source') {
    return (
      <span className="inline-block rounded-sm bg-destructive/15 px-1.5 font-mono text-destructive">
        ？<span className="sr-only">冇數據</span>
      </span>
    )
  }
  const filled = cell.source === 'estimated' || cell.source === 'set_point' || cell.source === 'previous'
  const alert = cell.source === 'status' && (cell.display.includes('警報') || cell.display.includes('跳掣'))
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap px-1 font-mono tabular-nums',
        cell.source === 'label' && 'text-muted-foreground',
        alert && 'font-semibold text-destructive',
      )}
    >
      {cell.display}
      {filled && (
        <>
          <sup aria-hidden="true" className="text-[0.7em] text-muted-foreground">
            *
          </sup>
          <span className="sr-only">（非實時讀數）</span>
        </>
      )}
    </span>
  )
}

export function CustomerSheetLegend() {
  return <p className="text-xs text-muted-foreground">* 非實時讀數，按 Set Point 帶入</p>
}
