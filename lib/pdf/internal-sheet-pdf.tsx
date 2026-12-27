import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtTime, fmtWeekday, hkDateOf, slotKey } from '@/lib/dates'
import { slotCellKind } from '@/lib/fridge-eligibility'
import { freezeStopLabel, freezeStopLabelSlot } from '@/lib/fridge-stop-slot'
import {
  STATUS_LABELS,
  entryTimeLabel,
  shownEntryDate,
  type FridgeRow,
  type Reading,
  type SheetInfo,
  type SheetSlot,
} from '@/lib/fridge-types'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'
import { comparePdfEntry, fmtPdfEntry } from '@/lib/pdf/legacy-format'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'
const ALERT = '#b42318'
const ROWS_PER_PAGE = 25
/** 櫃號收窄約 3 字元，空間撥畀入場；入場／離場長字串靠縮字唔拉高行. P.O 同備註一樣寬. */
const W = { idx: 18, container: 78, customer: 66, entry: 82, setPoint: 44, exit: 50, remark: 60, po: 60 }
/** A4 landscape width minus the page's horizontal padding. */
const PAGE_INNER = 841.89 - 40
const MOMENT_FS = 9
const MOMENT_FS_MIN = 6

const s = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, color: INK, paddingTop: 22, paddingBottom: 12, paddingHorizontal: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 6 },
  title: { fontSize: 16, fontWeight: 700 },
  sub: { fontSize: 10, color: MUTED },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    paddingVertical: 5,
    paddingHorizontal: 6,
    borderWidth: 0.75,
    borderColor: RULE,
  },
  metaLeft: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, flexGrow: 1 },
  metaItem: { flexDirection: 'row', gap: 4 },
  metaLabel: { color: MUTED },
  metaValue: { fontWeight: 700 },
  pageNum: { fontSize: 9, color: MUTED, marginLeft: 8 },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: HEAD_BG, fontWeight: 700, textAlign: 'center' },
  cell: {
    borderRightWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: RULE,
    paddingVertical: 2.5,
    paddingHorizontal: 1.5,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  center: { textAlign: 'center' },
  alert: { color: ALERT, fontWeight: 700 },
})

/** CJK is about 1em; digits and colon are narrower. Keep 12月07日14:30 on one line. */
function entryFontSize(text: string, colWidth: number) {
  if (!text) return 8
  let units = 0
  for (const ch of text) units += /[\u3400-\u9fff]/.test(ch) ? 1 : 0.56
  const size = Math.max(8, colWidth - 4) / Math.max(units, 1)
  return Math.max(6, Math.min(8, Math.floor(size * 10) / 10))
}

/** Shrink font so date/time stays on one line inside the column width. */
function momentFontSize(text: string, colWidth: number) {
  if (!text) return MOMENT_FS
  const avail = Math.max(8, colWidth - 3)
  // Mixed CJK/latin in NotoSansTC ≈ 0.55em per glyph for typical "MM-DD HH:mm"
  const needed = text.length * MOMENT_FS * 0.55
  if (needed <= avail) return MOMENT_FS
  return Math.max(MOMENT_FS_MIN, Math.round((avail / (text.length * 0.55)) * 10) / 10)
}

/** Shrink a remark so CJK stays on one line inside the column. */
function remarkFontSize(text: string, colWidth: number) {
  if (!text) return 8
  let units = 0
  for (const ch of text) units += /[\u3400-\u9fff]/.test(ch) ? 1 : 0.56
  const size = Math.max(8, colWidth - 4) / Math.max(units, 1)
  return Math.max(2.5, Math.min(8, Math.floor(size * 10) / 10))
}

/** Shrink so a whole P.O or temperature stays inside its column. */
function fitFontSize(text: string, colWidth: number, base: number, em: number, min: number) {
  if (!text) return base
  const avail = Math.max(8, colWidth - 4)
  if (text.length * base * em <= avail) return base
  return Math.max(min, Math.floor((avail / (text.length * em)) * 10) / 10)
}

function columnWidths(slotCount: number) {
  const fixed = W.idx + W.container + W.customer + W.entry + W.setPoint + W.exit + W.remark + W.po
  const slots = Math.max(slotCount, 1)
  return { temp: (PAGE_INNER - fixed) / slots, po: W.po }
}

/** One line so a long value shrinks instead of raising the row. */
function oneLine(text: string) {
  return text.replace(/ /g, '\u00a0')
}

function chunkRows<T>(rows: T[], size: number) {
  if (rows.length === 0) return [[]] as T[][]
  const pages: T[][] = []
  for (let i = 0; i < rows.length; i += size) pages.push(rows.slice(i, i + size))
  return pages
}

function readingText(reading: Reading | undefined) {
  if (!reading) return { text: '', alert: false }
  const value = reading.value === null ? '' : reading.value.toFixed(1)
  // Estimated values keep the same look as real readings — no "*", no「估算」label.
  if (reading.status === 'normal') return { text: value, alert: false }
  const label = STATUS_LABELS[reading.status] ?? reading.status
  return { text: value ? `${value} ${label}` : label, alert: reading.status === 'alarm' || reading.status === 'tripped' }
}

function freezeStopTimeOnDate(row: FridgeRow, date: string) {
  if (!row.freeze_stop_at || hkDateOf(row.freeze_stop_at) !== date) return null
  return fmtTime(row.freeze_stop_at) || null
}

/** Match on-screen fridge sheet: OUT / NIL / forced slot label / reading. */
function cellDisplay(row: FridgeRow, slot: SheetSlot, date: string, slotKeys: string[]) {
  const kind = slotCellKind(row, slot, date)
  if (kind === 'forced') return { text: slot.forced_label ?? '', alert: false }
  const stopTime = freezeStopTimeOnDate(row, date)
  const key = slotKey(slot.slot_time)
  if (stopTime) {
    const labelSlot = freezeStopLabelSlot(slotKeys, stopTime)
    if (labelSlot && key === labelSlot) return { text: freezeStopLabel(stopTime), alert: false }
    if (key > stopTime) return { text: 'OUT', alert: false }
  }
  if (kind === 'out') return { text: 'OUT', alert: false }
  if (kind === 'nil') return { text: 'NIL', alert: false }
  const reading = row.readings[slotKey(slot.slot_time)]
  const shown = readingText(reading)
  const manual = Boolean(reading && reading.value != null && !reading.isEstimated)
  if (row.broken && manual) return { ...shown, alert: true }
  return shown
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
  const ordered = [...rows].sort((a, b) => comparePdfEntry(a.entry_at, b.entry_at, a.container_no, b.container_no))
  const onSite = ordered.filter((r) => r.exit_date !== date).length
  const exited = ordered.length - onSite
  const newToday = ordered.filter((r) => r.isNewToday).length
  const pages = chunkRows(ordered, ROWS_PER_PAGE)
  const totalPages = pages.length
  const cols = columnWidths(slots.length)
  const slotKeys = slots.map((slot) => slotKey(slot.slot_time))

  return (
    <Document title={`雪櫃表 ${yard.code} ${date}`} author="港龍貨櫃">
      {pages.map((pageRows, pageIndex) => (
        <Page key={pageIndex} size="A4" orientation="landscape" style={s.page}>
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
            <View style={[s.tr, s.th]} wrap={false}>
              <HeadCell width={W.idx} text="#" />
              <HeadCell width={W.container} text="櫃號" />
              <HeadCell width={W.customer} text="客戶" />
              <HeadCell width={W.entry} text="入場" />
              <HeadCell width={W.setPoint} text="SET POINT" fontSize={7} />
              {slots.map((slot) => (
                <View key={slot.slot_time} style={[s.cell, { width: cols.temp }]}>
                  <Text style={[s.center, { fontSize: 7 }]}>{slot.label || slotKey(slot.slot_time)}</Text>
                </View>
              ))}
              <HeadCell width={W.exit} text="離場" />
              <HeadCell width={cols.po} text="P.O" fontSize={8} />
              <HeadCell width={W.remark} text="備註" />
            </View>

            {pageRows.map((row, i) => {
              const rowNo = pageIndex * ROWS_PER_PAGE + i + 1
              const entryText = fmtPdfEntry(shownEntryDate(row), row.entry_at, entryTimeLabel(row))
              const exitText = moment(row.exit_date ?? date, row.exit_at, row.exit_label, date)
              const remarkText = [row.long_run ? '長打' : '', row.broken ? '壞櫃' : '', row.remark].filter(Boolean).join(' ')
              return (
                <View key={row.id} style={s.tr} wrap={false}>
                  <BodyCell width={W.idx} text={String(rowNo)} center />
                  <BodyCell width={W.container} text={row.container_no} bold center />
                  <BodyCell width={W.customer} text={row.customer_name} center />
                  <BodyCell
                    width={W.entry}
                    text={entryText}
                    center
                    fontSize={entryFontSize(entryText, W.entry)}
                  />
                  <BodyCell width={W.setPoint} text={row.set_point === null ? '' : row.set_point.toFixed(1)} center />
                  {slots.map((slot) => {
                    const r = cellDisplay(row, slot, date, slotKeys)
                    const text = oneLine(r.text)
                    return (
                      <View key={slot.slot_time} style={[s.cell, { width: cols.temp }]}>
                        <Text
                          style={[
                            s.center,
                            { fontSize: fitFontSize(text, cols.temp, 8, 0.55, 5.5) },
                            r.alert ? s.alert : {},
                          ]}
                          wrap={false}
                        >
                          {text}
                        </Text>
                      </View>
                    )
                  })}
                  <BodyCell
                    width={W.exit}
                    text={exitText}
                    center
                    fontSize={momentFontSize(exitText, W.exit)}
                  />
                  <BodyCell
                    width={W.po}
                    text={oneLine(row.po ?? '')}
                    center
                    fontSize={fitFontSize(row.po ?? '', W.po, 8, 0.56, 3.5)}
                  />
                  <BodyCell
                    width={W.remark}
                    text={oneLine(remarkText)}
                    center
                    fontSize={remarkFontSize(remarkText, W.remark)}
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
  fontSize,
}: {
  width: number
  text: string
  center?: boolean
  bold?: boolean
  fontSize?: number
}) {
  return (
    <View style={[s.cell, { width }]}>
      <Text
        style={[center ? s.center : {}, bold ? { fontWeight: 700 } : {}, fontSize ? { fontSize } : {}]}
        wrap={false}
      >
        {text}
      </Text>
    </View>
  )
}
