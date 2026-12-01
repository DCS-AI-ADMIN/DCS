import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  FREEZE_LABELS,
  STATUS_LABELS,
  type CargoTransfer,
} from '@/lib/transfer-types'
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
  block: { marginBottom: 14, borderWidth: 0.75, borderColor: RULE },
  blockHead: { backgroundColor: HEAD_BG, paddingVertical: 5, paddingHorizontal: 6, borderBottomWidth: 0.75, borderColor: RULE },
  blockTitle: { fontSize: 10, fontWeight: 700 },
  blockMeta: { fontSize: 8, color: MUTED, marginTop: 2 },
  table: { borderTopWidth: 0, borderLeftWidth: 0, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: '#f3f6f9', fontWeight: 700 },
  cell: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE, paddingVertical: 3, paddingHorizontal: 3, justifyContent: 'center' },
  center: { textAlign: 'center' },
  empty: { marginTop: 24, color: MUTED, textAlign: 'center' },
  footer: { position: 'absolute', bottom: 16, left: 28, right: 28, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: MUTED },
})

const W = { no: 24, laden: 90, empty: 90, freeze: 48, set: 40 }

export function TransferSheetPdf({
  yard,
  date,
  transfers,
}: {
  yard: YardHeader
  date: string
  transfers: CargoTransfer[]
}) {
  return (
    <Document title={`過貨表 ${yard.code} ${date}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <View style={s.header} fixed>
          <View>
            <Text style={s.title}>港龍貨櫃 · {yard.name} 過貨表</Text>
            <Text style={s.sub}>
              {fmtDate(date)}（{fmtWeekday(date)}）· {transfers.length} 張
            </Text>
          </View>
        </View>

        {transfers.length === 0 ? (
          <Text style={s.empty}>呢日未有過貨紀錄。</Text>
        ) : (
          transfers.map((t) => (
            <View key={t.transfer_id} style={s.block} wrap={false}>
              <View style={s.blockHead}>
                <Text style={s.blockTitle}>
                  #{t.transfer_no} · {t.customer_name}
                </Text>
                <Text style={s.blockMeta}>
                  {STATUS_LABELS[t.status]} · {CONTAINER_TYPE_LABELS[t.container_type]} · {DATE_MODE_LABELS[t.date_mode]} ·{' '}
                  {t.quantity} 對
                </Text>
              </View>
              <View style={s.table}>
                <View style={[s.tr, s.th]}>
                  <Cell width={W.no} text="#" head center />
                  <Cell width={W.laden} text="原重櫃號" head />
                  <Cell width={W.empty} text="過吉櫃號" head />
                  <Cell width={W.freeze} text="打凍" head center />
                  <Cell width={W.set} text="Set" head center grow />
                </View>
                {t.pairs.map((p) => (
                  <View key={p.id} style={s.tr}>
                    <Cell width={W.no} text={String(p.pair_no)} center />
                    <Cell width={W.laden} text={p.laden_container_no ?? ''} />
                    <Cell width={W.empty} text={p.empty_container_no ?? ''} />
                    <Cell
                      width={W.freeze}
                      text={p.freeze_choice ? FREEZE_LABELS[p.freeze_choice] : ''}
                      center
                    />
                    <Cell
                      width={W.set}
                      text={p.set_point === null || p.set_point === undefined ? '' : Number(p.set_point).toFixed(1)}
                      center
                      grow
                    />
                  </View>
                ))}
              </View>
            </View>
          ))
        )}

        <View style={s.footer} fixed>
          <Text>
            {yard.name} · {yard.code}
          </Text>
          <Text render={({ pageNumber, totalPages }) => `第 ${pageNumber} / ${totalPages} 頁`} />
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
  grow,
}: {
  width: number
  text: string
  head?: boolean
  center?: boolean
  grow?: boolean
}) {
  return (
    <View style={[s.cell, head ? s.th : {}, grow ? { flex: 1 } : { width }]}>
      <Text style={center ? s.center : undefined}>{text}</Text>
    </View>
  )
}
