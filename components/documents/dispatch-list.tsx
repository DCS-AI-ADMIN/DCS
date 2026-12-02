import { Badge } from '@/components/ui/badge'
import type { EmailDispatch } from '@/lib/mail/dispatch'

const KIND_LABEL: Record<EmailDispatch['kind'], string> = {
  internal_bundle: '雪櫃表',
  customer_sheet: '客戶雪櫃表',
  customer_transfer: '過貨資料',
}

const STATUS_LABEL: Record<EmailDispatch['status'], string> = {
  pending: '待寄',
  sent: '已寄',
  failed: '失敗',
}

export function DispatchList({ rows }: { rows: EmailDispatch[] }) {
  if (rows.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">寄件清單</h3>
      <ul className="flex flex-col gap-1.5">
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center gap-2 rounded-md border bg-background/60 px-3 py-2 text-sm"
          >
            <Badge variant="outline">{KIND_LABEL[row.kind]}</Badge>
            <StatusBadge status={row.status} />
            <span className="font-mono text-xs sm:text-sm">{row.recipient}</span>
            <span className="text-xs text-muted-foreground">PDF {row.pdf_ids.length}</span>
            {row.error && <span className="w-full text-xs text-destructive">{row.error}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function StatusBadge({ status }: { status: EmailDispatch['status'] }) {
  if (status === 'sent') return <Badge variant="secondary">{STATUS_LABEL[status]}</Badge>
  if (status === 'failed') return <Badge variant="destructive">{STATUS_LABEL[status]}</Badge>
  return <Badge variant="outline">{STATUS_LABEL[status]}</Badge>
}
