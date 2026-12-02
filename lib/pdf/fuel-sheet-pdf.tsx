import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import {
  formatFuelPlateOrHour,
  type FuelBalance,
  type FuelLog,
} from '@/lib/fuel-types'
import { fmtDdMmYyyy, fmtTimeLoose, plainInt } from '@/lib/pdf/legacy-format'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

/** Match olddata/油表 letterhead layout, sized so a full day stays on one A4 page. */
const INK = '#000000'
const MIN_ROWS = 12

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 11,
    fontWeight: 700,
    color: INK,
    paddingTop: 18,
    paddingBottom: 20,
    paddingHorizontal: 28,
  },
  title: { fontSize: 20, fontWeight: 700, textAlign: 'center', marginBottom: 10 },
  metaBlock: { alignItems: 'flex-end', marginBottom: 8, paddingRight: 4 },
  metaLine: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 4, minWidth: 220 },
  metaLabel: { fontSize: 11, fontWeight: 700, marginRight: 8 },
  metaValue: {
    fontSize: 12,
    fontWeight: 700,
    minWidth: 110,
    textAlign: 'right',
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 1,
  },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: INK, marginTop: 2 },
  tr: { flexDirection: 'row' },
  cell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 2,
    paddingHorizontal: 2,
    justifyContent: 'center',
    minHeight: 16,
  },
  headText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
  bodyText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
  summary: { marginTop: 10, alignItems: 'flex-end', paddingRight: 4 },
  summaryLine: { flexDirection: 'row', alignItems: 'flex-end', marginBottom: 4, minWidth: 220 },
  summaryLabel: { fontSize: 11, fontWeight: 700, marginRight: 8 },
  summaryValue: {
    fontSize: 12,
    fontWeight: 700,
    minWidth: 110,
    textAlign: 'right',
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 1,
  },
  signRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    marginTop: 12,
    justifyContent: 'flex-end',
    paddingRight: 4,
  },
  signLabel: { fontSize: 11, fontWeight: 700, marginRight: 8 },
  signValue: {
    fontSize: 14,
    fontWeight: 700,
    minWidth: 80,
    textAlign: 'center',
    borderBottomWidth: 1,
    borderBottomColor: INK,
    paddingBottom: 1,
  },
})

const W = { company: 72, plate: 128, time: 58, use: 70, in: 70, var: 70 }

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  if (log.entry_type === 'variance') return log.company_name === '系統' ? '' : log.company_name
  return log.company_name
}

function qtyWithUnit(v: number | null | undefined) {
  const n = plainInt(v, '')
  return n ? `${n}升` : ''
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
  const tankDelta = logs.reduce((sum, l) => sum + Number(l.tank_delta), 0)
  const closingMeter = balance?.closing_meter ?? openingMeter + meterDelta
  const closingTank = balance?.closing_tank ?? openingTank + tankDelta
  const totalIn = logs.filter((l) => l.entry_type === 'refill').reduce((s, l) => s + Number(l.tank_delta), 0)
  const totalOut = logs.filter((l) => l.entry_type === 'consumption').reduce((s, l) => s + Number(l.meter_delta), 0)
  const totalVar = logs.filter((l) => l.entry_type === 'variance').reduce((s, l) => s + Number(l.tank_delta), 0)

  const rowSlots: (FuelLog | null)[] = [...logs]
  while (rowSlots.length < MIN_ROWS) rowSlots.push(null)

  return (
    <Document title={`油表 ${yard.code} ${date}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <Text style={s.title}>{yard.code}場每日出入油記錄表</Text>

        <View style={s.metaBlock}>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>日期:</Text>
            <Text style={s.metaValue}>{fmtDdMmYyyy(date)}</Text>
          </View>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>油錶上日結餘:</Text>
            <Text style={s.metaValue}>{plainInt(openingMeter)}</Text>
          </View>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>油缸上日結餘:</Text>
            <Text style={s.metaValue}>{qtyWithUnit(openingTank)}</Text>
          </View>
        </View>

        <View style={s.table}>
          <View style={s.tr}>
            <HeadCell width={W.company} text="公司" />
            <HeadCell width={W.plate} text="車牌 / 機鐘" />
            <HeadCell width={W.time} text="時間" />
            <HeadCell width={W.use} text="自用數" />
            <HeadCell width={W.in} text="來油數" />
            <HeadCell width={W.var} text="順差" />
          </View>
          {rowSlots.map((log, i) => (
            <View key={log?.fuel_log_id ?? `pad-${i}`} style={s.tr} wrap={false}>
              <BodyCell width={W.company} text={log ? displayCompany(log) : ''} />
              <BodyCell width={W.plate} text={log ? formatFuelPlateOrHour(log) : ''} />
              <BodyCell width={W.time} text={log ? fmtTimeLoose(log.event_time) : ''} />
              <BodyCell width={W.use} text={log?.entry_type === 'consumption' ? qtyWithUnit(log.meter_delta) : ''} />
              <BodyCell width={W.in} text={log?.entry_type === 'refill' ? qtyWithUnit(log.tank_delta) : ''} />
              <BodyCell width={W.var} text={log?.entry_type === 'variance' ? qtyWithUnit(log.tank_delta) : ''} />
            </View>
          ))}
        </View>

        <View style={s.summary}>
          <View style={s.summaryLine}>
            <Text style={s.summaryLabel}>順差:</Text>
            <Text style={s.summaryValue}>{totalVar ? qtyWithUnit(totalVar) : '升'}</Text>
          </View>
          <View style={s.summaryLine}>
            <Text style={s.summaryLabel}>總來油數:</Text>
            <Text style={s.summaryValue}>{totalIn ? qtyWithUnit(totalIn) : '升'}</Text>
          </View>
          <View style={s.summaryLine}>
            <Text style={s.summaryLabel}>總出油數:</Text>
            <Text style={s.summaryValue}>{totalOut ? qtyWithUnit(totalOut) : '升'}</Text>
          </View>
          <View style={s.summaryLine}>
            <Text style={s.summaryLabel}>油錶今日結餘:</Text>
            <Text style={s.summaryValue}>{plainInt(closingMeter)}</Text>
          </View>
          <View style={s.summaryLine}>
            <Text style={s.summaryLabel}>油缸今日結餘:</Text>
            <Text style={s.summaryValue}>{qtyWithUnit(closingTank)}</Text>
          </View>
        </View>

        <View style={s.signRow}>
          <Text style={s.signLabel}>簽署:</Text>
          <Text style={s.signValue}>{operatorName || ' '}</Text>
        </View>
      </Page>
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
