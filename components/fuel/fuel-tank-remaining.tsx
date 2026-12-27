import { Cylinder } from 'lucide-react'
import { FUEL_TANK_LOW_THRESHOLD, formatFuelQty } from '@/lib/fuel-types'
import { cn } from '@/lib/utils'

export function FuelTankRemaining({ value }: { value: number }) {
  const low = value < FUEL_TANK_LOW_THRESHOLD
  const qty = formatFuelQty(value)

  return (
    <p
      className={cn(
        'flex items-center gap-2 text-2xl font-bold tabular-nums',
        low && 'blink-tank-low',
      )}
      aria-label={low ? `油缸結餘 ${qty}，低於 ${FUEL_TANK_LOW_THRESHOLD}` : `油缸結餘 ${qty}`}
    >
      <Cylinder className="size-6 shrink-0" strokeWidth={2.25} aria-hidden="true" />
      <span>油缸結餘</span>
      <span>{qty}</span>
    </p>
  )
}
