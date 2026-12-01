import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import { FUEL_ENTRY_LABELS, type FuelBalance, type FuelLog } from '@/lib/fuel-types'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'

const s = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, color: INK, paddingTop: 28, paddingBottom: 36, paddingHorizontal: 28 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 },
  title: { fontSize: 15, fontWeight: 700 },
  sub: { fontSize: 9, color: MUTED, marginTop: 2 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 10, padding: 6, borderWidth: 0.75, borderColor: RULE },
  metaLabel: { color: MUTED },
  metaValue: { fontWeight: 700 },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: HEAD_BG, fontWeight: 700 },
  cell: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE, paddingVertical: 4, paddingHorizontal: 3, justifyContent: 'center' },
  center: { textAlign: 'center' },
  right: { textAlign: 'right' },
  empty: { marginTop: 24, color: MUTED, textAlign: 'center' },
  footer: { position: 'absolute', bottom: 16, left: 28, right: 28, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: MUTED },
})

const W = { no: 28, type: 40, company: 70, equip: 48, meter: 48, tank: 48, time: 40, hour: 44, note: 90 }

function n(v: number | null | undefined) {
  if (v === null || v === undefined) return '—'
  return Number(v).toFixed(2)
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

  return (
    <Document title={`油表 ${yard.code} ${date}`} author="港龍貨櫃">
      <Page size="A4" orientation="landscape" style={s.page}>
        <View style={s.header} fixed>
          <View>
            <Text style={s.title}>港龍貨櫃 · {yard.name} 油表</Text>
            <Text style={s.sub}>
              {fmtDate(date)}（{fmtWeekday(date)}）
            </Text>
          </View>
          <Text style={s.sub}>{sheetStatus === 'closed' ? '已埋數' : '未埋數（草稿）'}</Text>
        </View>

        <View style={s.metaRow}>
          <Text>
            <Text style={s.metaLabel}>使用者 </Text>
            <Text style={s.metaValue}>{operatorName || '未揀'}</Text>
          </Text>
          <Text>
            <Text style={s.metaLabel}>開市油錶 </Text>
            <Text style={s.metaValue}>{n(openingMeter)}</Text>
          </Text>
          <Text>
            <Text style={s.metaLabel}>開市油缸 </Text>
            <Text style={s.metaValue}>{n(openingTank)}</Text>
          </Text>
          <Text>
            <Text style={s.metaLabel}>結餘油錶 </Text>
            <Text style={s.metaValue}>{n(closingMeter)}</Text>
          </Text>
          <Text>
            <Text style={s.metaLabel}>結餘油缸 </Text>
            <Text style={s.metaValue}>{n(closingTank)}</Text>
          </Text>
          <Text>
            <Text style={s.metaLabel}>筆數 </Text>
            <Text style={s.metaValue}>{String(logs.length)}</Text>
          </Text>
        </View>

        {logs.length === 0 ? (
          <Text style={s.empty}>呢日未有油表紀錄。</Text>
        ) : (
          <View style={s.table}>
            <View style={[s.tr, s.th]} fixed>
              <Cell width={W.no} text="#" head />
              <Cell width={W.type} text="類型" head />
              <Cell width={W.company} text="公司" head />
              <Cell width={W.equip} text="設備" head />
              <Cell width={W.meter} text="油錶Δ" head right />
              <Cell width={W.tank} text="油缸Δ" head right />
              <Cell width={W.time} text="時間" head />
              <Cell width={W.hour} text="機鐘" head right />
              <Cell width={W.note} text="備註" head grow />
            </View>
            {logs.map((log) => (
              <View key={log.fuel_log_id} style={s.tr} wrap={false}>
                <Cell width={W.no} text={String(log.fuel_log_no)} center />
                <Cell width={W.type} text={FUEL_ENTRY_LABELS[log.entry_type]} center />
                <Cell width={W.company} text={log.company_name} />
                <Cell width={W.equip} text={log.equipment_label ?? ''} />
                <Cell width={W.meter} text={n(log.meter_delta)} right />
                <Cell width={W.tank} text={n(log.tank_delta)} right />
                <Cell width={W.time} text={log.event_time?.slice(0, 5) ?? ''} center />
                <Cell width={W.hour} text={log.hour_meter == null ? '' : Number(log.hour_meter).toFixed(1)} right />
                <Cell width={W.note} text={log.note ?? ''} grow />
              </View>
            ))}
          </View>
        )}

        <View style={s.footer} fixed>
          <Text>
            {yard.name} · {yard.code}
          </Text>
          <Text
            render={({ pageNumber, totalPages }) => `第 ${pageNumber} / ${totalPages} 頁`}
          />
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
    <View style={[s.cell, head ? s.th : {}, grow ? { flex: 1 } : { width }]}>
      <Text style={center ? s.center : right ? s.right : undefined}>{text}</Text>
    </View>
  )
}
