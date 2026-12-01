import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtTime, hkDateOf, slotKey } from '@/lib/dates'
import { sortFridgeRowsByEntry } from '@/lib/fridge'
import { STATUS_LABELS, type FridgeRow, type Reading, type SheetInfo, type SheetSlot } from '@/lib/fridge-types'
import { fmtDdMmYyyy, fmtMonthDayZh, fmtTimeLoose } from '@/lib/pdf/legacy-format'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

/** Match legacy internal 雪櫃表 (landscape): 港龍雪櫃溫度時間記錄表 + sample column wording. */
const INK = '#000000'
const ALERT = '#b42318'
const ROWS_PER_PAGE = 25

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 11,
    fontWeight: 700,
    color: INK,
    paddingTop: 14,
    paddingBottom: 28,
    paddingHorizontal: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  title: { fontSize: 16, fontWeight: 700 },
  format: { fontSize: 12, fontWeight: 700 },
  dateLabel: { fontSize: 16, fontWeight: 700 },
  table: { borderTopWidth: 1.25, borderLeftWidth: 1.25, borderColor: INK },
  tr: { flexDirection: 'row' },
  cell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 2,
    paddingHorizontal: 1,
    justifyContent: 'center',
    minHeight: 18,
  },
  headText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
  bodyText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
  alert: { color: ALERT, fontWeight: 700 },
  footer: {
    position: 'absolute',
    bottom: 10,
    left: 14,
    right: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 11,
    fontWeight: 700,
  },
})

const W = {
  no: 22,
  company: 70,
  container: 88,
  time: 42,
  entryDate: 52,
  setTemp: 42,
  exit: 48,
  po: 48,
}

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

function entryTimeText(row: FridgeRow) {
  if (row.entry_label) return row.entry_label
  return fmtTimeLoose(fmtTime(row.entry_at) || row.entry_at)
}

function exitTimeText(row: FridgeRow, sheetDate: string) {
  if (row.exit_label) return row.exit_label
  if (!row.exit_at) return ''
  const day = hkDateOf(row.exit_at)
  const t = fmtTimeLoose(fmtTime(row.exit_at))
  return day === sheetDate ? t : `${fmtMonthDayZh(day)} ${t}`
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
  const sorted = sortFridgeRowsByEntry(rows)
  const pages = chunkRows(sorted, ROWS_PER_PAGE)
  const signer = sheet.operator_name || ''

  return (
    <Document title={`雪櫃表 ${yard.code} ${date}`} author="港龍貨櫃">
      {pages.map((pageRows, pageIndex) => (
        <Page key={pageIndex} size="A4" orientation="landscape" style={s.page}>
          <View style={s.header} fixed>
            <Text style={s.title}>港龍雪櫃溫度時間記錄表</Text>
            <Text style={s.format}>格式:DD/MM</Text>
            <Text style={s.dateLabel}>日期: {fmtDdMmYyyy(date)}</Text>
          </View>

          <View style={s.table}>
            <View style={s.tr} fixed>
              <HeadCell width={W.no} text="NO" />
              <HeadCell width={W.company} text="公司名稱" />
              <HeadCell width={W.container} text="柜號" />
              <HeadCell width={W.time} text="時間" />
              <HeadCell width={W.entryDate} text="入櫃日期" />
              <HeadCell width={W.setTemp} text="set temp" />
              {slots.map((slot) => (
                <View key={slot.slot_time} style={[s.cell, { flex: 1, minWidth: 34 }]}>
                  <Text style={s.headText}>{slot.label || slotKey(slot.slot_time)}</Text>
                </View>
              ))}
              <HeadCell width={W.exit} text="走櫃時間" />
              <HeadCell width={W.po} text="PO." />
            </View>

            {pageRows.map((row, i) => {
              const rowNo = pageIndex * ROWS_PER_PAGE + i + 1
              const entryDate = row.declared_entry_date ?? row.entry_date
              return (
                <View key={row.id} style={s.tr} wrap={false}>
                  <BodyCell width={W.no} text={String(rowNo)} />
                  <BodyCell width={W.company} text={row.customer_name} />
                  <BodyCell width={W.container} text={row.container_no} />
                  <BodyCell width={W.time} text={entryTimeText(row)} />
                  <BodyCell width={W.entryDate} text={fmtMonthDayZh(entryDate)} />
                  <BodyCell width={W.setTemp} text={row.set_point === null ? '' : String(row.set_point)} />
                  {slots.map((slot) => {
                    const r = readingText(row.readings[slotKey(slot.slot_time)], slot.forced_label)
                    return (
                      <View key={slot.slot_time} style={[s.cell, { flex: 1, minWidth: 34 }]}>
                        <Text style={[s.bodyText, r.alert ? s.alert : {}]}>{r.text}</Text>
                      </View>
                    )
                  })}
                  <BodyCell width={W.exit} text={exitTimeText(row, date)} />
                  <BodyCell width={W.po} text={row.po ?? ''} />
                </View>
              )
            })}

            {pageRows.length === 0 && (
              <View style={s.tr}>
                <View style={[s.cell, { flex: 1 }]}>
                  <Text style={s.bodyText}>當日冇雪櫃</Text>
                </View>
              </View>
            )}
          </View>

          <View style={s.footer} fixed>
            <Text>早更簽署: {signer}</Text>
            <Text>夜更簽署: {signer}</Text>
            <Text>
              日期: {fmtDdMmYyyy(date)}　　P.{pageIndex + 1}
            </Text>
          </View>
        </Page>
      ))}
    </Document>
  )
}

function HeadCell({ width, text }: { width: number; text: string }) {
  return (
    <View style={[s.cell, { width }]}>
      <Text style={s.headText}>{text}</Text>
    </View>
  )
}

function BodyCell({ width, text }: { width: number; text: string }) {
  return (
    <View style={[s.cell, { width }]}>
      <Text style={s.bodyText}>{text}</Text>
    </View>
  )
}
