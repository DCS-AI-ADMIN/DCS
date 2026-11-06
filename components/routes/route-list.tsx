import type { RoutePosition } from '@/lib/routes'

export function RouteList({ positions }: { positions: RoutePosition[] }) {
  if (positions.length === 0) return null
  return (
    <section aria-labelledby="route-order-heading" className="flex flex-col gap-3 rounded-md border bg-card p-4">
      <h2 id="route-order-heading" className="text-lg font-semibold">
        巡櫃次序
      </h2>
      <ol className="flex flex-col divide-y">
        {positions.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">{p.sequence}</span>
            <span className="font-mono font-semibold">{p.containerNo}</span>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">
              {p.bay}・{p.row} 行・{p.tier} 樓
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
