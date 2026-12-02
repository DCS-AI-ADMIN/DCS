import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtTime, fmtWeekday, hkDateOf, slotKey } from '@/lib/dates'
import { STATUS_LABELS, type FridgeRow, type Reading, type SheetInfo, type SheetSlot } from '@/lib/fridge-types'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'
const ALERT = '#b42318'
const ROWS_PER_PAGE = 25

const s = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 8, color: INK, paddingTop: 12, paddingBottom: 10, paddingHorizontal: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 },
  title: { fontSize: 14, fontWeight: 700 },
  sub: { fontSize: 9, color: MUTED },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderWidth: 0.75,
    borderColor: RULE,
  },
  metaLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, flexGrow: 1 },
  metaItem: { flexDirection: 'row', gap: 3 },
  metaLabel: { color: MUTED, fontSize: 8 },
  metaValue: { fontWeight: 700, fontSize: 8 },
  pageNum: { fontSize: 8, color: MUTED, marginLeft: 8 },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: HEAD_BG, fontWeight: 700, textAlign: 'center' },
  cell: {
    borderRightWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: RULE,
    paddingVertical: 1.25,
    paddingHorizontal: 1,
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  alert: { color: ALERT, fontWeight: 700 },
})

/** Landscape A4 ~809pt: wider 櫃號, tighter 入場/離場/溫度欄. */
const W = { idx: 16, container: 92, customer: 62, entry: 48, setPoint: 42, exit: 48, remark: 56 }
const TEMP_MIN = 20

function chunkRows<T>(rows: T[], size: number) {
  if (rows.length === 0) return [[]] as T[][]
  const pages: T[][] = []
  for (let i = 0; i < rows.length; i += size) pages.push(rows.slice(i, i + size))
  return pages
}

function readingText(reading: Reading | undefined, forced: string | null) {
  if (forced) return { text: forced, alert: false }
  if (!reading) return { text: '', alert: false }
  const value = reading.value === null ? '' : reading.value.toFixed(1)
  if (reading.status === 'normal') return { text: `${value}${reading.isEstimated ? '*' : ''}`, alert: false }
  const label = STATUS_LABELS[reading.status] ?? reading.status
  return { text: value ? `${value} ${label}` : label, alert: reading.status === 'alarm' || reading.status === 'tripped' }
}

function moment(date: string, at: string | null, label: string | null, sheetDate: string) {
  if (label) return label
  if (!at) return ''
  const day = hkDateOf(at)
  return day === sheetDate ? fmtTime(at) : `${fmtDate(day).slice(0, 5)} ${fmtTime(at)}`
}

export function InternalSheetPdf({
  yard,
  date,
  sheet,
  slots,
  rows,
}: {
  yard: YardHeader
  date: string
  sheet: SheetInfo
  slots: SheetSlot[]
  rows: FridgeRow[]
}) {
  const onSite = rows.filter((r) => r.exit_date !== date).length
  const exited = rows.length - onSite
  const newToday = rows.filter((r) => r.isNewToday).length
  const pages = chunkRows(rows, ROWS_PER_PAGE)
  const totalPages = pages.length

  return (
    <Document title={`雪櫃表 ${yard.code} ${date}`} author="港龍貨櫃">
      {pages.map((pageRows, pageIndex) => (
        <Page key={pageIndex} size="A4" orientation="landscape" style={s.page} wrap={false}>
          <View style={s.header}>
            <Text style={s.title}>港龍貨櫃 · {yard.name} 雪櫃表</Text>
            <Text style={s.sub}>{sheet.status === 'closed' ? '已埋數' : '未埋數（草稿）'}</Text>
          </View>

          <View style={s.metaRow}>
            <View style={s.metaLeft}>
              <Meta label="日期" value={`${fmtDate(date)}（${fmtWeekday(date)}）`} />
              <Meta label="使用者" value={sheet.operator_name || '未揀'} />
              <Meta label="承上" value={String(sheet.opening_fridge_count)} />
              <Meta label="今日新入" value={String(newToday)} />
              <Meta label="今日離場" value={String(exited)} />
              <Meta label="現時在場" value={String(onSite)} />
              {sheet.early_close_at && (
                <Meta label="提早收工" value={`${sheet.early_close_at.slice(0, 5)} ${sheet.early_close_reason ?? ''}`} />
              )}
            </View>
            <Text style={s.pageNum}>
              第 {pageIndex + 1} / {totalPages} 頁
            </Text>
          </View>

          <View style={s.table}>
            <View style={[s.tr, s.th]}>
              <HeadCell width={W.idx} text="#" />
              <HeadCell width={W.container} text="櫃號" />
              <HeadCell width={W.customer} text="客戶" />
              <HeadCell width={W.entry} text="入場" />
              <HeadCell width={W.setPoint} text="SET POINT" fontSize={6.5} />
              {slots.map((slot) => (
                <View key={slot.slot_time} style={[s.cell, { flex: 1, minWidth: TEMP_MIN }]}>
                  <Text style={[s.center, { fontSize: 6.5 }]}>{slot.label || slotKey(slot.slot_time)}</Text>
                </View>
              ))}
              <HeadCell width={W.exit} text="離場" />
              <HeadCell width={W.remark} text="備註" />
            </View>

            {pageRows.map((row, i) => {
              const rowNo = pageIndex * ROWS_PER_PAGE + i + 1
              return (
                <View key={row.id} style={s.tr} wrap={false}>
                  <BodyCell width={W.idx} text={String(rowNo)} center />
                  <BodyCell width={W.container} text={row.container_no} bold />
                  <BodyCell width={W.customer} text={row.customer_name} center />
                  <BodyCell width={W.entry} text={moment(row.entry_date, row.entry_at, row.entry_label, date)} center />
                  <BodyCell width={W.setPoint} text={row.set_point === null ? '' : row.set_point.toFixed(1)} center />
                  {slots.map((slot) => {
                    const r = readingText(row.readings[slotKey(slot.slot_time)], slot.forced_label)
                    return (
                      <View key={slot.slot_time} style={[s.cell, { flex: 1, minWidth: TEMP_MIN }]}>
                        <Text style={[s.center, { fontSize: 7.5 }, r.alert ? s.alert : {}]}>{r.text}</Text>
                      </View>
                    )
                  })}
                  <BodyCell width={W.exit} text={moment(row.exit_date ?? date, row.exit_at, row.exit_label, date)} center />
                  <BodyCell
                    width={W.remark}
                    text={[row.long_run ? '長打' : '', row.remark].filter(Boolean).join(' ')}
                    center
                  />
                </View>
              )
            })}

            {pageRows.length === 0 && (
              <View style={s.tr}>
                <View style={[s.cell, { flex: 1 }]}>
                  <Text style={s.center}>當日冇雪櫃</Text>
                </View>
              </View>
            )}
          </View>
        </Page>
      ))}
    </Document>
  )
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.metaItem}>
      <Text style={s.metaLabel}>{label}</Text>
      <Text style={s.metaValue}>{value}</Text>
    </View>
  )
}

function HeadCell({ width, text, fontSize }: { width: number; text: string; fontSize?: number }) {
  return (
    <View style={[s.cell, { width }]}>
      <Text style={[s.center, fontSize ? { fontSize } : {}]}>{text}</Text>
    </View>
  )
}

function BodyCell({
  width,
  text,
  center,
  bold,
}: {
  width: number
  text: string
  center?: boolean
  bold?: boolean
}) {
  return (
    <View style={[s.cell, { width }]}>
      <Text style={[center ? s.center : {}, bold ? { fontWeight: 700 } : {}]} wrap={false}>
        {text}
      </Text>
    </View>
  )
}
