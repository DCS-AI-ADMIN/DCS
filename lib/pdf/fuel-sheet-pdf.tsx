import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import {
  formatFuelPlateOrHour,
  tankDeltaForBalance,
  type FuelBalance,
  type FuelLog,
} from '@/lib/fuel-types'
import { fmtDdMmYyyy, fmtTimeLoose, plainInt } from '@/lib/pdf/legacy-format'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

/** A4 fuel sheet: 8 equal blankable rows; meta/summary right-aligned to table edge. */
const INK = '#000000'
/** Same header wash as internal 雪櫃表 PDF. */
const HEAD_BG = '#e8edf2'
const COLS = { company: 78, plate: 130, time: 70, use: 78, in: 78, var: 78 }
const TABLE_W = COLS.company + COLS.plate + COLS.time + COLS.use + COLS.in + COLS.var
/** Fixed label column so every ":" shares one vertical line (最長：油錶今日結餘). */
const LABEL_W = 128
const VALUE_W = 150
const FIELD_GAP = 8
const ROW_COUNT = 8
const ROW_H = 34
const FIELD_LABEL_FS = 18
/** Green: top/bottom field values (+3, bold). */
const FIELD_VALUE_FS = 21
/** Blue: table body cells (+2, regular). */
const BODY_FS = 18

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: FIELD_LABEL_FS,
    fontWeight: 700,
    color: INK,
    paddingTop: 24,
    paddingBottom: 28,
    paddingHorizontal: 40,
  },
  title: { fontSize: 32, fontWeight: 700, textAlign: 'center', marginBottom: 12 },
  table: {
    width: TABLE_W,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
    borderColor: INK,
    marginTop: 6,
  },
  tr: { flexDirection: 'row' },
  cell: {
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: INK,
    paddingHorizontal: 3,
    justifyContent: 'center',
    height: ROW_H,
  },
  headCell: {
    borderRightWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: INK,
    backgroundColor: HEAD_BG,
    paddingHorizontal: 3,
    justifyContent: 'center',
    height: 30,
  },
  headText: { fontSize: 17, fontWeight: 700, textAlign: 'center' },
  bodyText: { fontSize: BODY_FS, fontWeight: 400, textAlign: 'center' },
  fields: { width: TABLE_W, marginTop: 4, marginBottom: 4 },
  fieldRow: {
    width: TABLE_W,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    marginBottom: 6,
  },
  fieldLabel: {
    width: LABEL_W,
    fontSize: FIELD_LABEL_FS,
    fontWeight: 700,
    textAlign: 'right',
    marginRight: FIELD_GAP,
  },
  fieldValue: {
    width: VALUE_W,
    fontSize: FIELD_VALUE_FS,
    fontWeight: 700,
    textAlign: 'right',
    borderBottomWidth: 1.25,
    borderBottomColor: INK,
    paddingBottom: 1,
  },
  summary: { width: TABLE_W, marginTop: 14 },
  signWrap: { width: TABLE_W, marginTop: 16 },
})

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'variance') return ''
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  return log.company_name
}

/** Show "N升" only when there is a numeric value; otherwise blank (underline still draws). */
function qtyWithUnit(v: number | null | undefined) {
  const n = plainInt(v, '')
  return n ? `${n}升` : ' '
}

function qtyOrBlank(v: number) {
  return v ? qtyWithUnit(v) : ' '
}

function rowQty(log: FuelLog, kind: 'use' | 'in' | 'var') {
  if (kind === 'use' && log.entry_type === 'consumption') return qtyWithUnit(log.meter_delta).trim()
  if (kind === 'in' && log.entry_type === 'refill') return qtyWithUnit(log.tank_delta).trim()
  if (kind === 'var' && log.entry_type === 'variance') return qtyWithUnit(log.tank_delta).trim()
  return ''
}

/** Row counts as having data only if plate/time/qty exists — company alone is not enough. */
function rowHasData(log: FuelLog) {
  return Boolean(
    formatFuelPlateOrHour(log) ||
      fmtTimeLoose(log.event_time) ||
      rowQty(log, 'use') ||
      rowQty(log, 'in') ||
      rowQty(log, 'var'),
  )
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.fieldRow}>
      <Text style={s.fieldLabel}>{label}</Text>
      <Text style={s.fieldValue}>{value || ' '}</Text>
    </View>
  )
}

export function FuelSheetPdf({
  yard,
  date,
  sheetStatus: _sheetStatus,
  balance,
  logs,
  operatorName = null,
}: {
  yard: YardHeader
  date: string
  sheetStatus: 'open' | 'closed'
  balance: FuelBalance | null
  logs: FuelLog[]
  operatorName?: string | null
}) {
  void _sheetStatus
  const openingMeter = balance?.opening_meter ?? 0
  const openingTank = balance?.opening_tank ?? 0
  const meterDelta = logs.reduce((sum, l) => sum + Number(l.meter_delta), 0)
  const tankDelta = logs.reduce((sum, l) => sum + tankDeltaForBalance(l), 0)
  // Always derive from logs so later 入油 after 順差 is never dropped.
  const closingMeter = openingMeter + meterDelta
  const closingTank = openingTank + tankDelta
  // 總來油數 includes generator refills; 油缸結餘 only counts affects_tank rows.
  const totalIn = logs.filter((l) => l.entry_type === 'refill').reduce((s, l) => s + Number(l.tank_delta), 0)
  const totalOut = logs.filter((l) => l.entry_type === 'consumption').reduce((s, l) => s + Number(l.meter_delta), 0)
  const totalVar = logs.filter((l) => l.entry_type === 'variance').reduce((s, l) => s + Number(l.tank_delta), 0)

  // Table includes auto 順差 as its own row (company / plate / time left blank).
  const tableLogs = logs.filter(
    (l) => l.entry_type === 'consumption' || l.entry_type === 'refill' || l.entry_type === 'variance',
  )
  const rowSlots: (FuelLog | null)[] = Array.from({ length: ROW_COUNT }, (_, i) => tableLogs[i] ?? null)

  return (
    <Document title={`油表 ${yard.code} ${date}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{yard.code}場每日出入油記錄表</Text>

        <View style={s.fields}>
          <FieldRow label="日期:" value={fmtDdMmYyyy(date)} />
          <FieldRow label="油錶上日結餘:" value={plainInt(openingMeter)} />
          <FieldRow label="油缸上日結餘:" value={qtyWithUnit(openingTank)} />
        </View>

        <View style={s.table}>
          <View style={s.tr} wrap={false}>
            <HeadCell width={COLS.company} text="公司" />
            <HeadCell width={COLS.plate} text="車牌 / 機鐘" />
            <HeadCell width={COLS.time} text="時間" />
            <HeadCell width={COLS.use} text="自用數" />
            <HeadCell width={COLS.in} text="來油數" />
            <HeadCell width={COLS.var} text="順差" />
          </View>
          {rowSlots.map((log, i) => {
            const show = Boolean(log && rowHasData(log))
            const isVar = log?.entry_type === 'variance'
            return (
              <View key={log?.fuel_log_id ?? `pad-${i}`} style={s.tr} wrap={false}>
                <BodyCell width={COLS.company} text={show && log && !isVar ? displayCompany(log) : ''} />
                <BodyCell
                  width={COLS.plate}
                  text={show && log && !isVar ? formatFuelPlateOrHour(log) : ''}
                />
                <BodyCell
                  width={COLS.time}
                  text={show && log && !isVar ? fmtTimeLoose(log.event_time) : ''}
                />
                <BodyCell width={COLS.use} text={show && log ? rowQty(log, 'use') : ''} />
                <BodyCell width={COLS.in} text={show && log ? rowQty(log, 'in') : ''} />
                <BodyCell width={COLS.var} text={show && log ? rowQty(log, 'var') : ''} />
              </View>
            )
          })}
        </View>

        <View style={s.summary}>
          <FieldRow label="順差:" value={qtyOrBlank(totalVar)} />
          <FieldRow label="總來油數:" value={qtyOrBlank(totalIn)} />
          <FieldRow label="總出油數:" value={qtyOrBlank(totalOut)} />
          <FieldRow label="油錶今日結餘:" value={plainInt(closingMeter)} />
          <FieldRow label="油缸今日結餘:" value={qtyWithUnit(closingTank)} />
        </View>

        <View style={s.signWrap}>
          <FieldRow label="簽署:" value={operatorName?.trim() || ' '} />
        </View>
      </Page>
    </Document>
  )
}

function HeadCell({ width, text }: { width: number; text: string }) {
  return (
    <View style={[s.headCell, { width }]}>
      <Text style={s.headText}>{text}</Text>
    </View>
  )
}

function BodyCell({ width, text }: { width: number; text: string }) {
  return (
    <View style={[s.cell, { width }]}>
      <Text style={s.bodyText}>{text || ' '}</Text>
    </View>
  )
}
