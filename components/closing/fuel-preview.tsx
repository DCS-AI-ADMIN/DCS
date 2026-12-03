'use client'

import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import {
  FUEL_ENTRY_LABELS,
  formatFuelPlateOrHour,
  formatFuelQty,
  tankDeltaForBalance,
  type FuelBalance,
  type FuelLog,
} from '@/lib/fuel-types'
import { cn } from '@/lib/utils'

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'variance') return ''
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  return log.company_name
}

export function FuelPreview({
  logs,
  balance,
}: {
  logs: FuelLog[]
  balance: FuelBalance | null
}) {
  const [open, setOpen] = useState(true)

  const totals = useMemo(() => {
    const openingMeter = balance?.opening_meter ?? 0
    const openingTank = balance?.opening_tank ?? 0
    const meterDelta = logs.reduce((s, l) => s + Number(l.meter_delta), 0)
    const tankDelta = logs.reduce((s, l) => s + tankDeltaForBalance(l), 0)
    return {
      openingMeter,
      openingTank,
      closingMeter: balance?.closing_meter ?? openingMeter + meterDelta,
      closingTank: balance?.closing_tank ?? openingTank + tankDelta,
      outTotal: logs.filter((l) => l.entry_type === 'consumption').reduce((s, l) => s + Number(l.meter_delta), 0),
      inTotal: logs.filter((l) => l.entry_type === 'refill').reduce((s, l) => s + Number(l.tank_delta), 0),
      varianceTotal: logs.filter((l) => l.entry_type === 'variance').reduce((s, l) => s + Number(l.tank_delta), 0),
      count: logs.length,
    }
  }, [balance, logs])

  return (
    <div className="rounded-md border bg-card">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-medium">
            當日油表
            <span className="ml-2 font-mono text-sm font-normal text-muted-foreground">{totals.count} 筆</span>
          </span>
          <span className="text-sm text-muted-foreground">
            出油 {formatFuelQty(totals.outTotal)} · 來油 {formatFuelQty(totals.inTotal)}
            {totals.varianceTotal ? ` · 順差 ${formatFuelQty(totals.varianceTotal)}` : ''}
          </span>
          <span className="font-mono text-sm tabular-nums">
            結餘油缸 {formatFuelQty(totals.closingTank)}
          </span>
        </span>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="flex flex-col gap-3 border-t px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <Stat label="開市油錶" value={totals.openingMeter} />
            <Stat label="開市油缸" value={totals.openingTank} />
            <Stat label="結餘油錶" value={totals.closingMeter} />
            <Stat label="結餘油缸" value={totals.closingTank} />
          </div>

          {logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">未有油表紀錄。</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full min-w-[640px] border-collapse text-sm">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground">
                    <th className="px-2 py-1.5 text-left font-medium">#</th>
                    <th className="px-2 py-1.5 text-left font-medium">類型</th>
                    <th className="px-2 py-1.5 text-left font-medium">公司</th>
                    <th className="px-2 py-1.5 text-left font-medium">車牌／機鐘</th>
                    <th className="px-2 py-1.5 text-left font-medium">時間</th>
                    <th className="px-2 py-1.5 text-right font-medium">自用</th>
                    <th className="px-2 py-1.5 text-right font-medium">來油</th>
                    <th className="px-2 py-1.5 text-right font-medium">順差</th>
                    <th className="px-2 py-1.5 text-left font-medium">備註</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.fuel_log_id} className="border-b last:border-0">
                      <td className="px-2 py-1.5 font-mono">{log.day_seq}</td>
                      <td className="px-2 py-1.5">
                        <Badge variant="outline">{FUEL_ENTRY_LABELS[log.entry_type]}</Badge>
                      </td>
                      <td className="px-2 py-1.5">{log.entry_type === 'variance' ? '' : displayCompany(log)}</td>
                      <td className="px-2 py-1.5 font-mono text-xs">
                        {log.entry_type === 'variance' ? '' : formatFuelPlateOrHour(log) || '—'}
                      </td>
                      <td className="px-2 py-1.5 font-mono text-xs">
                        {log.entry_type === 'variance' ? '' : log.event_time?.slice(0, 5) || '—'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {log.entry_type === 'consumption' ? formatFuelQty(log.meter_delta) : ''}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {log.entry_type === 'refill' ? formatFuelQty(log.tank_delta) : ''}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {log.entry_type === 'variance' ? formatFuelQty(log.tank_delta) : ''}
                      </td>
                      <td className="px-2 py-1.5 text-muted-foreground">
                        {log.entry_type === 'variance'
                          ? `目標 ${formatFuelQty(log.variance_target)}（前 ${formatFuelQty(log.variance_base)}）`
                          : log.note || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="font-mono font-semibold tabular-nums">{formatFuelQty(value)}</span>
    </span>
  )
}
