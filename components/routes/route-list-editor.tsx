'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { QuickEntry } from '@/components/routes/quick-entry'
import { RouteList } from '@/components/routes/route-list'
import { routeEntryHref } from '@/components/routes/entry-href'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'

export function RouteListEditor({
  yard,
  date,
  bays,
  positions,
  unplaced,
  editable,
  entryBay,
  entryRow,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  editable: boolean
  entryBay: string | null
  entryRow: number | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(Boolean(entryBay))
  const [bay, setBay] = useState<string | null>(entryBay)
  const [row, setRow] = useState<number | null>(entryRow)

  function writeScope(nextBay: string | null, nextRow: number | null) {
    router.replace(routeEntryHref(yard, date, nextBay, nextRow), { scroll: false })
  }

  function onScope(nextBay: string | null, nextRow: number | null) {
    setBay(nextBay)
    setRow(nextRow)
    writeScope(nextBay, nextRow)
  }

  function focus(nextBay: string, nextRow?: number) {
    setBay(nextBay)
    setRow(nextRow ?? null)
    setOpen(true)
    writeScope(nextBay, nextRow ?? null)
  }

  return (
    <>
      {editable && (
        <QuickEntry
          yard={yard}
          date={date}
          bays={bays}
          positions={positions}
          unplaced={unplaced}
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            if (!next) writeScope(null, null)
          }}
          bay={bay}
          row={row}
          onScope={onScope}
        />
      )}
      <RouteList
        yard={yard}
        date={date}
        bays={bays}
        positions={positions}
        unplaced={unplaced}
        editable={editable}
        onFocusEntry={editable ? focus : undefined}
      />
    </>
  )
}
