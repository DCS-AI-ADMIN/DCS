import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate } from '@/lib/dates'
import {
  formatFuelPlateOrHour,
  formatFuelQty,
  type FuelBalance,
  type FuelLog,
} from '@/lib/fuel-types'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#1f2328'

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 10,
    color: INK,
    paddingTop: 36,
    paddingBottom: 40,
    paddingHorizontal: 40,
  },
  title: { fontSize: 16, fontWeight: 700, textAlign: 'center', marginBottom: 14 },
  metaBlock: { marginBottom: 10 },
  metaLine: { flexDirection: 'row', marginBottom: 3 },
  metaLabel: { width: 100, color: MUTED },
  metaValue: { fontWeight: 700 },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: RULE, marginTop: 6 },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: '#f0f0f0', fontWeight: 700 },
  cell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: RULE,
    paddingVertical: 4,
    paddingHorizontal: 3,
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  right: { textAlign: 'right' },
  summary: { marginTop: 14, alignSelf: 'flex-end', width: 220 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  signRow: { flexDirection: 'row', marginTop: 28, alignItems: 'flex-end' },
  signLabel: { width: 48, color: MUTED },
  signValue: { fontSize: 12, fontWeight: 700, minWidth: 80, borderBottomWidth: 0.75, borderColor: RULE, paddingBottom: 2 },
})

const W = { company: 90, plate: 110, time: 50, use: 55, in: 55, var: 50 }

function n(v: number | null | undefined) {
  return formatFuelQty(v, '')
}

function displayCompany(log: FuelLog) {
  if (log.entry_type === 'refill') return log.supplier_name || log.company_name
  if (log.entry_type === 'variance') return log.company_name === '系統' ? '' : log.company_name
  return log.company_name
}

export function FuelSheetPdf({
  yard,
  date,
  sheetStatus,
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
  const openingMeter = balance?.opening_meter ?? 0
  const openingTank = balance?.opening_tank ?? 0
  const meterDelta = logs.reduce((sum, l) => sum + Number(l.meter_delta), 0)
  const tankDelta = logs.reduce((sum, l) => sum + Number(l.tank_delta), 0)
  const closingMeter = balance?.closing_meter ?? openingMeter + meterDelta
  const closingTank = balance?.closing_tank ?? openingTank + tankDelta
  const totalIn = logs.filter((l) => l.entry_type === 'refill').reduce((s, l) => s + Number(l.tank_delta), 0)
  const totalOut = logs.filter((l) => l.entry_type === 'consumption').reduce((s, l) => s + Number(l.meter_delta), 0)
  const totalVar = logs.filter((l) => l.entry_type === 'variance').reduce((s, l) => s + Number(l.tank_delta), 0)

  // Keep empty rows so sheet looks like the Excel template (~11 data rows)
  const rowSlots: (FuelLog | null)[] = [...logs]
  while (rowSlots.length < 11) rowSlots.push(null)

  const dateParts = date.split('-')
  const dateDisplay =
    dateParts.length === 3 ? `${Number(dateParts[2])}/${Number(dateParts[1])}/${dateParts[0]}` : fmtDate(date)

  return (
    <Document title={`油表 ${yard.code} ${date}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <Text style={s.title}> {yard.code}場每日出入油記錄表</Text>

        <View style={s.metaBlock}>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>日期:</Text>
            <Text style={s.metaValue}>{dateDisplay}</Text>
          </View>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>油錶上日結餘:</Text>
            <Text style={s.metaValue}>{n(openingMeter)}</Text>
          </View>
          <View style={s.metaLine}>
            <Text style={s.metaLabel}>油缸上日結餘:</Text>
            <Text style={s.metaValue}>{n(openingTank)}升</Text>
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.tr, s.th]}>
            <Cell width={W.company} text="公司" head center />
            <Cell width={W.plate} text="車牌 / 機鐘" head center />
            <Cell width={W.time} text="時間" head center />
            <Cell width={W.use} text="自用數" head center />
            <Cell width={W.in} text="來油數" head center />
            <Cell width={W.var} text="順差" head center grow />
          </View>
          {rowSlots.map((log, i) => (
            <View key={log?.fuel_log_id ?? `pad-${i}`} style={s.tr} wrap={false}>
              <Cell width={W.company} text={log ? displayCompany(log) : ''} />
              <Cell width={W.plate} text={log ? formatFuelPlateOrHour(log) : ''} center />
              <Cell width={W.time} text={log?.event_time?.slice(0, 5) || ''} center />
              <Cell width={W.use} text={log?.entry_type === 'consumption' ? `${n(log.meter_delta)}升` : ''} right />
              <Cell width={W.in} text={log?.entry_type === 'refill' ? `${n(log.tank_delta)}升` : ''} right />
              <Cell width={W.var} text={log?.entry_type === 'variance' ? `${n(log.tank_delta)}升` : ''} right grow />
            </View>
          ))}
        </View>

        <View style={s.summary}>
          <View style={s.summaryRow}>
            <Text>順差:</Text>
            <Text>{n(totalVar)}升</Text>
          </View>
          <View style={s.summaryRow}>
            <Text>總來油數:</Text>
            <Text>{n(totalIn)}升</Text>
          </View>
          <View style={s.summaryRow}>
            <Text>總出油數:</Text>
            <Text>{n(totalOut)}升</Text>
          </View>
          <View style={s.summaryRow}>
            <Text>油錶今日結餘:</Text>
            <Text>{n(closingMeter)}</Text>
          </View>
          <View style={s.summaryRow}>
            <Text>油缸今日結餘:</Text>
            <Text>{n(closingTank)}升</Text>
          </View>
        </View>

        <View style={s.signRow}>
          <Text style={s.signLabel}>簽署:</Text>
          <Text style={s.signValue}>{operatorName || ''}</Text>
          <Text style={{ marginLeft: 12, fontSize: 8, color: MUTED }}>
            {sheetStatus === 'closed' ? '已埋數' : '未埋數（草稿）'}
          </Text>
        </View>
      </Page>
    </Document>
  )
}

function Cell({
  width,
  text,
  head,
  center,
  right,
  grow,
}: {
  width: number
  text: string
  head?: boolean
  center?: boolean
  right?: boolean
  grow?: boolean
}) {
  return (
    <View style={[s.cell, grow ? { flexGrow: 1 } : { width }, head ? s.th : {}]}>
      <Text style={[center ? s.center : {}, right ? s.right : {}]}>{text}</Text>
    </View>
  )
}
