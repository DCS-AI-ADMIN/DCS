import Link from 'next/link'
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react'
import type { ClosingCheck } from '@/lib/closing'

export function ClosingChecklist({ check, yard, date }: { check: ClosingCheck; yard: string; date: string }) {
  const missingByContainer = new Map<string, { customer: string; slots: string[] }>()
  for (const m of check.missing_readings) {
    const entry = missingByContainer.get(m.container_no) ?? { customer: m.customer, slots: [] }
    entry.slots.push(m.slot)
    missingByContainer.set(m.container_no, entry)
  }

  const allClear =
    check.blockers.length === 0 &&
    check.missing_readings.length === 0 &&
    check.missing_set_point.length === 0 &&
    check.no_source.length === 0

  if (allClear) {
    return (
      <p className="flex items-center gap-2 text-sm font-medium text-primary">
        <CircleCheck className="size-4" aria-hidden="true" />
        全部溫度已抄齊，可以埋數。
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {check.blockers.length > 0 && (
        <Group tone="error" title="未能埋數">
          {check.blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </Group>
      )}

      {check.no_source.length > 0 && (
        <Group tone="error" title={`冇數據可以補（${check.no_source.length} 格）`}>
          {check.no_source.map((n) => (
            <li key={`${n.container_no}-${n.slot}`}>
              <span className="font-mono">{n.container_no}</span>（{n.customer}）{n.slot} — 冇 Set Point 亦冇上一格，客戶表會留空
            </li>
          ))}
        </Group>
      )}

      {check.missing_set_point.length > 0 && (
        <Group tone="warn" title={`未填 Set Point（${check.missing_set_point.length} 隻）`}>
          {check.missing_set_point.map((m) => (
            <li key={m.container_no}>
              <span className="font-mono">{m.container_no}</span>（{m.customer}）
            </li>
          ))}
        </Group>
      )}

      {missingByContainer.size > 0 && (
        <Group tone="warn" title={`未抄溫度（${check.missing_readings.length} 格，會自動補上）`}>
          {[...missingByContainer.entries()].map(([no, { customer, slots }]) => (
            <li key={no}>
              <span className="font-mono">{no}</span>（{customer}）：
              <span className="font-mono tabular-nums">{slots.join('、')}</span>
            </li>
          ))}
        </Group>
      )}

      <p className="text-sm text-muted-foreground">
        要補抄？去{' '}
        <Link href={`/${yard}/fridge?date=${date}`} className="font-medium text-primary underline underline-offset-4">
          雪櫃表
        </Link>{' '}
        填好再返嚟。
      </p>
    </div>
  )
}

function Group({ tone, title, children }: { tone: 'error' | 'warn'; title: string; children: React.ReactNode }) {
  const Icon = tone === 'error' ? CircleAlert : TriangleAlert
  return (
    <div className="flex flex-col gap-2">
      <h3 className={`flex items-center gap-2 text-sm font-semibold ${tone === 'error' ? 'text-destructive' : 'text-foreground'}`}>
        <Icon className="size-4" aria-hidden="true" />
        {title}
      </h3>
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto pl-6 text-sm leading-relaxed">{children}</ul>
    </div>
  )
}
