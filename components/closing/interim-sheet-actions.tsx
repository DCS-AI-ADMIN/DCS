'use client'

import { useTransition } from 'react'
import { Download, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { sendInterimCustomerSheet } from '@/app/(app)/[yard]/closing/actions'
import { openInterimExport, useInterimFillGate } from '@/components/closing/interim-fill-gate'
import { Button } from '@/components/ui/button'
import { ExcelIcon } from '@/components/documents/excel-icon'

export function InterimSheetActions({
  yard,
  date,
  customerId,
  asOf,
  canSend,
}: {
  yard: string
  date: string
  customerId: string
  customerName: string
  asOf: string
  canSend: boolean
  missingCount: number
}) {
  const gate = useInterimFillGate()
  const [pending, start] = useTransition()
  const busy = pending || Boolean(gate?.pending)
  const asOfQuery = `asOf=${encodeURIComponent(asOf)}`
  const pdfHref = `/${yard}/documents/customer/${date}/${customerId}?${asOfQuery}`
  const excelHref = `/${yard}/documents/customer/${date}/${customerId}/excel?${asOfQuery}`

  function exportSheet(href: string, newTab?: boolean) {
    start(async () => {
      await openInterimExport(href, gate, { newTab })
    })
  }

  function send() {
    start(async () => {
      if (gate) {
        const ok = await gate.run()
        if (!ok) return
      }
      const result = await sendInterimCustomerSheet(yard, date, customerId, { skipFillPrompt: true })
      if (result.error) {
        toast.error(result.error)
        return
      }
      toast.success(result.ok || '已寄出中途客戶雪櫃表')
    })
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => exportSheet(pdfHref, true)}>
        PDF
      </Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => exportSheet(`${pdfHref}&download`)}>
        <Download />
        下載
      </Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => exportSheet(excelHref)}>
        <ExcelIcon className="size-4" />
        Excel
      </Button>
      {canSend && (
        <Button variant="outline" size="sm" disabled={busy} onClick={() => send()}>
          <Mail />
          寄中途表
        </Button>
      )}
    </div>
  )
}
