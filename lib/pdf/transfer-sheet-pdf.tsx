import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  type CargoTransfer,
} from '@/lib/transfer-types'
import { fmtMonthDayZh } from '@/lib/pdf/legacy-format'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

/** Match olddata/過貨 letterhead samples (PMingLiU / Calibri sizes). */
const INK = '#000000'

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 10,
    color: INK,
    paddingTop: 40,
    paddingBottom: 40,
    paddingHorizontal: 48,
  },
  letterhead: { alignItems: 'center', marginBottom: 10 },
  company: { fontSize: 29, fontWeight: 700, textAlign: 'center' },
  en: { fontSize: 18, fontWeight: 700, textAlign: 'center', marginTop: 4 },
  address: { fontSize: 10, textAlign: 'center', marginTop: 6 },
  web: { fontSize: 10, textAlign: 'center', marginTop: 2 },
  phoneRow: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 4 },
  phone: { fontSize: 10 },
  meta: { marginTop: 12, marginBottom: 4 },
  toFrom: { flexDirection: 'row', marginBottom: 4, alignItems: 'baseline' },
  toFromLabel: { fontSize: 14, fontWeight: 700, width: 52 },
  toFromValue: { fontSize: 13, fontWeight: 700 },
  subject: { fontSize: 16, fontWeight: 700, textAlign: 'center', marginTop: 8, marginBottom: 6 },
  yardLine: { flexDirection: 'row', marginBottom: 10, alignItems: 'baseline' },
  yardLabel: { fontSize: 19, fontWeight: 700 },
  yardValue: { fontSize: 19, fontWeight: 700, marginLeft: 8 },
  tableWrap: { flexDirection: 'row', borderWidth: 2, borderColor: INK },
  dateCol: {
    width: 72,
    borderRightWidth: 1,
    borderColor: INK,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  dateHead: {
    width: 72,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateText: { fontSize: 14, fontWeight: 700, textAlign: 'center' },
  rightTable: { flexGrow: 1 },
  tr: { flexDirection: 'row' },
  th: { borderBottomWidth: 1, borderColor: INK },
  cell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 28,
  },
  cellLast: {
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 28,
    flexGrow: 1,
  },
  headText: { fontSize: 14, fontWeight: 700, textAlign: 'center' },
  noText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
  cntrText: { fontSize: 19, fontWeight: 700, textAlign: 'center' },
  arrowText: { fontSize: 10, fontWeight: 700, textAlign: 'center' },
})

const W = { no: 28, laden: 150, arrow: 28 }

export type CustomerTransferPdfProps = {
  yard: YardHeader
  date: string
  customerName: string
  pairs: { laden: string; empty: string }[]
}

export function CustomerTransferPdf({ yard, date, customerName, pairs }: CustomerTransferPdfProps) {
  const email = yard.email || `${yard.code.toLowerCase()}@dragoncontainer.com.hk`
  const rows = pairs.length > 0 ? pairs : [{ laden: '', empty: '' }]

  return (
    <Document title={`${customerName}過貨資料 ${date} ${yard.code}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <View style={s.letterhead}>
          <Text style={s.company}>港龍貨櫃服務有限公司</Text>
          <Text style={s.en}>DRAGON CONTAINER SERVICES LTD.</Text>
          {yard.address ? <Text style={s.address}>{yard.address}</Text> : null}
          <Text style={s.web}>http :// www.dragoncontainer.com     E-mail : {email}</Text>
          <View style={s.phoneRow}>
            <Text style={s.phone}>電話: {yard.tel || ''}</Text>
            <Text style={s.phone}>FAX: {yard.fax || ''}</Text>
          </View>
        </View>

        <View style={s.meta}>
          <View style={s.toFrom}>
            <Text style={s.toFromLabel}>TO:</Text>
            <Text style={s.toFromValue}>{customerName}</Text>
          </View>
          <View style={s.toFrom}>
            <Text style={s.toFromLabel}>FROM:</Text>
            <Text style={s.toFromValue}>{yard.name}</Text>
          </View>
        </View>

        <Text style={s.subject}>過貨資料</Text>
        <View style={s.yardLine}>
          <Text style={s.yardLabel}>場地 :</Text>
          <Text style={s.yardValue}>{yard.name}</Text>
        </View>

        <View style={s.tableWrap}>
          <View style={{ width: 72 }}>
            <View style={s.dateHead}>
              <Text style={s.dateText}>日期</Text>
            </View>
            <View style={[s.dateCol, { flexGrow: 1, minHeight: Math.max(rows.length, 1) * 28 }]}>
              <Text style={s.dateText}>{pairs.length > 0 ? fmtMonthDayZh(date) : ''}</Text>
            </View>
          </View>

          <View style={s.rightTable}>
            <View style={[s.tr, s.th]}>
              <View style={[s.cell, { width: W.no }]}>
                <Text style={s.headText}> </Text>
              </View>
              <View style={[s.cell, { width: W.laden }]}>
                <Text style={s.headText}>原櫃</Text>
              </View>
              <View style={[s.cell, { width: W.arrow }]}>
                <Text style={s.headText}> </Text>
              </View>
              <View style={s.cellLast}>
                <Text style={s.headText}>轉櫃櫃號</Text>
              </View>
            </View>
            {rows.map((pair, i) => (
              <View key={`${pair.laden}-${pair.empty}-${i}`} style={s.tr} wrap={false}>
                <View style={[s.cell, { width: W.no }]}>
                  <Text style={s.noText}>{String(i + 1)}</Text>
                </View>
                <View style={[s.cell, { width: W.laden }]}>
                  <Text style={s.cntrText}>{pair.laden}</Text>
                </View>
                <View style={[s.cell, { width: W.arrow }]}>
                  <Text style={s.arrowText}>{pair.laden || pair.empty ? '→' : ''}</Text>
                </View>
                <View style={s.cellLast}>
                  <Text style={s.cntrText}>{pair.empty}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </Page>
    </Document>
  )
}

export function TransferSheetPdf({
  yard,
  date,
  transfers,
}: {
  yard: YardHeader
  date: string
  transfers: CargoTransfer[]
}) {
  const drafts = transfers.filter((t) => t.status === 'draft')
  const confirmed = transfers.filter((t) => t.status === 'confirmed')
  const hasDrafts = drafts.length > 0
  const single = transfers.length === 1 ? transfers[0] : null
  const title = single
    ? `過貨 #${single.transfer_no} · ${single.customer_name} ${yard.code} ${date}`
    : `過貨表 ${yard.code} ${date}`

  return (
    <Document title={title} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <Text style={s.company}>
          {single
            ? `港龍貨櫃 · ${yard.name} 過貨（${single.status === 'draft' ? '草稿' : '已確認'}）`
            : `港龍貨櫃 · ${yard.name} 過貨表（內部）`}
        </Text>
        <Text style={s.address}>
          {single
            ? `${date} · #${single.transfer_no} · ${single.customer_name}`
            : `${date} · 共 ${transfers.length} 張（已確認 ${confirmed.length}｜草稿 ${drafts.length}）`}
        </Text>
        {!single && hasDrafts ? (
          <Text style={{ marginTop: 6, fontSize: 11, fontWeight: 700 }}>
            ※ 本預覽含未確認草稿，正式對外請只用已確認資料
          </Text>
        ) : null}
        {single?.status === 'draft' ? (
          <Text style={{ marginTop: 6, fontSize: 11, fontWeight: 700 }}>
            ※ 呢份係未確認草稿，正式對外請確認後再用
          </Text>
        ) : null}

        {confirmed.length > 0 ? (
          <View style={{ marginTop: 12 }}>
            {!single ? (
              <Text style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>已確認</Text>
            ) : null}
            {confirmed.map((t) => (
              <TransferSheetBlock key={t.transfer_id} transfer={t} />
            ))}
          </View>
        ) : null}

        {hasDrafts ? (
          <View style={{ marginTop: 14 }}>
            {!single ? (
              <Text style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>草稿（未確認）</Text>
            ) : null}
            {drafts.map((t) => (
              <TransferSheetBlock key={t.transfer_id} transfer={t} draft />
            ))}
          </View>
        ) : null}
      </Page>
    </Document>
  )
}

function TransferSheetBlock({ transfer: t, draft = false }: { transfer: CargoTransfer; draft?: boolean }) {
  return (
    <View style={{ marginTop: 8, paddingTop: 4, borderTopWidth: 0.5, borderTopColor: '#999' }}>
      <Text style={{ fontWeight: 700, fontSize: 12 }}>
        #{t.transfer_no} · {t.customer_name}
        {draft ? ' 【草稿】' : ' 【已確認】'}
      </Text>
      <Text style={{ marginTop: 2, fontSize: 9, color: '#444' }}>
        {DATE_MODE_LABELS[t.date_mode]} · {CONTAINER_TYPE_LABELS[t.container_type]} · {t.quantity} 對
      </Text>
      {t.pairs.map((p) => (
        <Text key={p.id} style={{ marginTop: 2, fontSize: 10 }}>
          {p.pair_no}. {p.laden_container_no ?? '—'} → {p.empty_container_no ?? '—'}
        </Text>
      ))}
    </View>
  )
}
