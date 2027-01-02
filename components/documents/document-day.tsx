'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, Download, FileText } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { InterimFillGateProvider, openInterimExport, useInterimFillGate } from '@/components/closing/interim-fill-gate'
import { DispatchList } from '@/components/documents/dispatch-list'
import { DispatchQueueButton } from '@/components/documents/dispatch-queue-button'
import { DispatchSendButton } from '@/components/documents/dispatch-send-button'
import { ExcelIcon } from '@/components/documents/excel-icon'
import { RearchiveButton } from '@/components/documents/rearchive-button'
import { SheetBundleExportButton } from '@/components/documents/sheet-bundle-export-button'
import { TransferCloseoutChecklist } from '@/components/documents/transfer-closeout-checklist'
import { TransferExportButton } from '@/components/transfers/transfer-export-button'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import type { EmailDispatch } from '@/lib/mail/dispatch'
import { cn } from '@/lib/utils'

type Day = {
  business_date: string
  status: 'open' | 'closed'
  operator_name: string | null
  needs_pdf_regen: boolean
  archiveCount: number
  canRearchive: boolean
  canQueueEmail: boolean
  canSendEmail: boolean
  canFill: boolean
  dispatches: EmailDispatch[]
  customers: {
    id: string
    name: string
    short_code: string | null
    print_customer_sheet: boolean
    count: number
    archivedRevision: number | null
  }[]
  showFuel: boolean
  transferCount: number
  transferCustomers: {
    customerId: string | null
    customerName: string
    archivedRevision: number | null
  }[]
  internalRevision: number | null
  asOf: string | null
}

export function DocumentDay({
  yard,
  day,
  defaultOpen = false,
  transferExportRoot = '',
  sheetsExportRoot = '',
}: {
  yard: string
  day: Day
  defaultOpen?: boolean
  /** Settings → 本機 PDF 路徑 → 過貨表 */
  transferExportRoot?: string
  /** Settings → 本機 PDF 路徑 → 雪櫃／客戶雪櫃／油表共用根目錄 */
  sheetsExportRoot?: string
}) {
  const forceOpen = day.needs_pdf_regen
  const [open, setOpen] = useState(defaultOpen || forceOpen)
  const expanded = open || forceOpen
  /** One-time include for customers without 需要客戶雪櫃表 (session only, no settings change). */
  const [extraExportIds, setExtraExportIds] = useState<string[]>([])

  const base = `/${yard}/documents`
  const date = day.business_date
  const printable = day.customers.filter((c) => c.print_customer_sheet)
  const others = day.customers.filter((c) => !c.print_customer_sheet)
  const showArchiveHints = day.status === 'closed'
  const liveDocs = day.needs_pdf_regen
  const liveHint = liveDocs ? '即時資料（非封存版本；請重新封存）' : undefined

  const exportCustomers = useMemo(() => {
    const extras = new Set(extraExportIds)
    return day.customers
      .filter((c) => c.print_customer_sheet || extras.has(c.id))
      .map((c) => ({ id: c.id, name: c.name }))
  }, [day.customers, extraExportIds])

  function toggleExtra(id: string, on: boolean) {
    setExtraExportIds((prev) => (on ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)))
  }

  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-label={fmtDate(date)}>
      <button
        type="button"
        className="flex w-full flex-wrap items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={expanded}
        onClick={() => setOpen((v) => !v)}
      >
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-mono text-base font-semibold">
            {fmtDate(date)}
            <span className="ml-2 font-sans text-sm font-normal text-muted-foreground">{fmtWeekday(date)}</span>
          </h2>
          {day.status === 'closed' ? <Badge variant="secondary">已埋數</Badge> : <Badge variant="outline">未埋數</Badge>}
          {day.needs_pdf_regen && <Badge variant="destructive">要重新封存</Badge>}
          {liveDocs && expanded && <Badge variant="outline">下載為即時資料</Badge>}
          {showArchiveHints && day.archiveCount > 0 && !day.needs_pdf_regen && (
            <Badge variant="outline">已封存 {day.archiveCount}</Badge>
          )}
          <span className="text-sm text-muted-foreground">使用者：{day.operator_name || '未揀'}</span>
        </div>
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <DayBody
          yard={yard}
          day={day}
          date={date}
          base={base}
          printable={printable}
          others={others}
          showArchiveHints={showArchiveHints}
          liveDocs={liveDocs}
          liveHint={liveHint}
          exportCustomers={exportCustomers}
          extraExportIds={extraExportIds}
          toggleExtra={toggleExtra}
          transferExportRoot={transferExportRoot}
          sheetsExportRoot={sheetsExportRoot}
        />
      )}
    </section>
  )
}

function DayBody({
  yard,
  day,
  date,
  base,
  printable,
  others,
  showArchiveHints,
  liveDocs,
  liveHint,
  exportCustomers,
  extraExportIds,
  toggleExtra,
  transferExportRoot,
  sheetsExportRoot,
}: {
  yard: string
  day: Day
  date: string
  base: string
  printable: Day['customers']
  others: Day['customers']
  showArchiveHints: boolean
  liveDocs: boolean
  liveHint: string | undefined
  exportCustomers: { id: string; name: string }[]
  extraExportIds: string[]
  toggleExtra: (id: string, on: boolean) => void
  transferExportRoot: string
  sheetsExportRoot: string
}) {
  const body = (
        <div className="flex flex-col gap-4 border-t px-4 py-4">
          <div className="flex flex-wrap items-center gap-3">
            {day.canRearchive && day.status === 'closed' && (day.needs_pdf_regen || day.archiveCount === 0) && (
              <RearchiveButton yard={yard} date={date} />
            )}
            {day.canQueueEmail && day.status === 'closed' && day.archiveCount > 0 && !day.needs_pdf_regen && (
              <DispatchQueueButton yard={yard} date={date} />
            )}
            {day.canSendEmail &&
              day.status === 'closed' &&
              day.dispatches.some((d) => d.status === 'pending' || d.status === 'failed') && (
                <DispatchSendButton yard={yard} date={date} />
              )}
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <DocLink
                href={`${base}/internal/${date}`}
                excelHref={`${base}/internal/${date}/excel`}
                label={
                  liveDocs
                    ? '雪櫃表（即時）'
                    : day.internalRevision
                      ? `雪櫃表（r${day.internalRevision}）`
                      : '雪櫃表'
                }
                title={liveHint}
                excelLive={liveDocs}
                primary
              />
              {day.showFuel && <DocLink href={`${base}/fuel/${date}`} label="油表" title={liveHint} />}
              <SheetBundleExportButton
                yard={yard}
                date={date}
                live={liveDocs}
                includeFuel={day.showFuel}
                configuredRoot={sheetsExportRoot}
                customers={exportCustomers}
                gateInterim={Boolean(day.asOf)}
              />
            </div>

            {(day.status === 'closed' || day.asOf) && (
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {day.asOf ? `客戶雪櫃表（截至 ${day.asOf}）` : '客戶雪櫃表'}
                </h3>
                {day.customers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">當日冇客戶雪櫃記錄。</p>
                ) : (
                  <>
                    {printable.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {printable.map((c) => (
                          <DocLink
                            key={c.id}
                            href={customerSheetHref(base, date, c.id, day.asOf)}
                            excelHref={customerSheetExcelHref(base, date, c.id, day.asOf)}
                            label={`${c.name}（${c.count}${
                              day.asOf ? ` · 截至 ${day.asOf}` : liveDocs ? ' · 即時' : c.archivedRevision ? ` · r${c.archivedRevision}` : ''
                            }）`}
                            title={liveHint ?? c.name}
                            excelLive={liveDocs}
                            gateInterim={Boolean(day.asOf)}
                          />
                        ))}
                      </div>
                    )}
                    {others.length > 0 && (
                      <div className="flex flex-col gap-2 rounded-md border border-dashed p-3">
                        <p className="text-xs text-muted-foreground">
                          呢啲客戶平時唔使客戶表。要今次一齊匯出，勾「今次匯出」即可（唔使改設定）。
                        </p>
                        <ul className="flex flex-col gap-2">
                          {others.map((c) => {
                            const checked = extraExportIds.includes(c.id)
                            const checkId = `extra-export-${date}-${c.id}`
                            return (
                              <li key={c.id} className="flex flex-wrap items-center gap-3">
                                <div className="flex items-center gap-2">
                                  <Checkbox
                                    id={checkId}
                                    checked={checked}
                                    onCheckedChange={(v) => toggleExtra(c.id, v === true)}
                                  />
                                  <Label htmlFor={checkId} className="text-xs font-normal text-muted-foreground">
                                    今次匯出
                                  </Label>
                                </div>
                                <DocLink
                                  href={customerSheetHref(base, date, c.id, day.asOf)}
                                  excelHref={customerSheetExcelHref(base, date, c.id, day.asOf)}
                                  label={`${c.name}（${c.count}${
                                    day.asOf ? ` · 截至 ${day.asOf}` : liveDocs ? ' · 即時' : c.archivedRevision ? ` · r${c.archivedRevision}` : ''
                                  }）`}
                                  title={liveHint ?? `${c.name}（預設唔印客戶表）`}
                                  excelLive={liveDocs}
                                  muted={!checked}
                                  gateInterim={Boolean(day.asOf)}
                                />
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {(day.transferCustomers.length > 0 || (day.transferCount > 0 && day.status === 'closed')) && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">客戶過貨資料</h3>
                {day.transferCustomers.length > 0 && (
                  <TransferExportButton
                    yard={yard}
                    date={date}
                    configuredRoot={transferExportRoot}
                    customers={day.transferCustomers.map((c) => ({
                      customerId: c.customerId,
                      customerName: c.customerName,
                    }))}
                  />
                )}
              </div>

              {day.transferCount > 0 && day.status === 'closed' && (
                <TransferCloseoutChecklist yard={yard} date={date} />
              )}

              {day.transferCustomers.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {day.transferCustomers.map((c) => {
                    const slug = c.customerId ?? encodeURIComponent(c.customerName)
                    return (
                      <DocLink
                        key={`${c.customerId ?? c.customerName}`}
                        href={`${base}/transfers/${date}/${slug}`}
                        label={`${c.customerName}${
                          liveDocs ? ' · 即時' : c.archivedRevision ? ` · r${c.archivedRevision}` : ''
                        }`}
                        title={liveHint ?? c.customerName}
                      />
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {day.status === 'closed' && <DispatchList rows={day.dispatches} />}
        </div>
  )

  if (!day.asOf) return body
  return (
    <InterimFillGateProvider yard={yard} date={date} canFill={day.canFill}>
      {body}
    </InterimFillGateProvider>
  )
}

function customerSheetHref(base: string, date: string, customerId: string, asOf: string | null) {
  const href = `${base}/customer/${date}/${customerId}`
  return asOf ? `${href}?asOf=${encodeURIComponent(asOf)}` : href
}

function customerSheetExcelHref(base: string, date: string, customerId: string, asOf: string | null) {
  const href = `${base}/customer/${date}/${customerId}/excel`
  return asOf ? `${href}?asOf=${encodeURIComponent(asOf)}` : href
}

function withQueryFlag(href: string, flag: string) {
  return href.includes('?') ? `${href}&${flag}` : `${href}?${flag}`
}

function DocLink({
  href,
  excelHref,
  label,
  title,
  primary,
  muted,
  excelLive,
  gateInterim,
}: {
  href: string
  excelHref?: string
  label: string
  title?: string
  primary?: boolean
  muted?: boolean
  excelLive?: boolean
  gateInterim?: boolean
}) {
  const gate = useInterimFillGate()
  const excelTitle = excelLive
    ? `下載 Excel（即時資料，非封存版本）：${label}`
    : `下載 Excel：${label}`

  async function gatedOpen(nextHref: string, newTab?: boolean) {
    await openInterimExport(nextHref, gateInterim ? gate : null, { newTab })
  }

  return (
    <span
      className={`inline-flex items-stretch overflow-hidden rounded-md border text-sm ${
        primary ? 'border-primary' : ''
      } ${muted ? 'opacity-60' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      <a
        href={href}
        target="_blank"
        rel="noopener"
        title={title}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={(e) => {
          if (!gateInterim) return
          e.preventDefault()
          void gatedOpen(href, true)
        }}
      >
        <FileText className="size-4" aria-hidden="true" />
        {label}
      </a>
      <a
        href={withQueryFlag(href, 'download')}
        className="inline-flex items-center border-l px-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title={title ?? `下載 PDF：${label}`}
        onClick={(e) => {
          if (!gateInterim) return
          e.preventDefault()
          void gatedOpen(withQueryFlag(href, 'download'))
        }}
      >
        <Download className="size-4" aria-hidden="true" />
        <span className="sr-only">下載 PDF {label}</span>
      </a>
      {excelHref ? (
        <a
          href={excelHref}
          className="inline-flex items-center border-l px-2 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={excelTitle}
          onClick={(e) => {
            if (!gateInterim) return
            e.preventDefault()
            void gatedOpen(excelHref)
          }}
        >
          <ExcelIcon className="size-4" />
          <span className="sr-only">{excelTitle}</span>
        </a>
      ) : null}
    </span>
  )
}
