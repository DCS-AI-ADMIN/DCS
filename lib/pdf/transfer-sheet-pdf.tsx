import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import {
  CONTAINER_TYPE_LABELS,
  DATE_MODE_LABELS,
  type CargoTransfer,
} from '@/lib/transfer-types'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import { primaryEmail } from '@/lib/emails'
import { PDF_FONT } from '@/lib/pdf/fonts'
import type { YardHeader } from '@/lib/pdf/data'

/** Match legacy 過貨 letterhead sample typography (Noto Sans TC ≈ 微軟正黑體). */
const INK = '#000000'
const MUTED = '#757575'
/** Same header wash as 雪櫃表 PDF. */
const HEAD_BG = '#e8edf2'

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 10,
    color: INK,
    paddingTop: 36,
    paddingBottom: 40,
    paddingHorizontal: 48,
  },
  letterhead: { alignItems: 'flex-start', marginBottom: 22 },
  company: { fontSize: 20, fontWeight: 700, textAlign: 'left', lineHeight: 1.25 },
  en: { fontSize: 13, fontWeight: 700, textAlign: 'left', marginTop: 2, lineHeight: 1.25 },
  address: { fontSize: 10, fontWeight: 400, textAlign: 'left', marginTop: 5, lineHeight: 1.35, color: MUTED },
  contactLine: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    marginTop: 2,
  },
  contactText: { fontSize: 10, fontWeight: 400, lineHeight: 1.35, color: MUTED },
  contactGap: { width: 36 },
  infoBlock: { marginTop: 8, marginBottom: 12 },
  subject: { fontSize: 16, fontWeight: 400, textAlign: 'left', marginBottom: 0 },
  subjectSpacer: { height: 16 },
  infoLine: { flexDirection: 'row', marginBottom: 4, alignItems: 'baseline' },
  /** Labels match letterhead contact grey (blue circle); values stay black bold. */
  infoLabel: { width: 48, fontSize: 10, fontWeight: 400, color: MUTED },
  infoValue: { fontSize: 14, fontWeight: 700, color: INK },
  /** Narrower than page so 原櫃／轉櫃 sit closer; left edge aligns with letterhead text. */
  tableWrap: { width: 420, alignSelf: 'flex-start', borderWidth: 1, borderColor: INK },
  tr: { flexDirection: 'row' },
  headRow: { flexDirection: 'row', backgroundColor: HEAD_BG },
  cell: {
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 30,
  },
  cellLast: {
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 30,
  },
  headCell: {
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: HEAD_BG,
    minHeight: 28,
  },
  headCellLast: {
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 7,
    paddingHorizontal: 4,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: HEAD_BG,
    minHeight: 28,
  },
  headText: { fontSize: 14, fontWeight: 700, textAlign: 'center' },
  noText: { fontSize: 12, fontWeight: 400, textAlign: 'center' },
  cntrText: { fontSize: 16, fontWeight: 400, textAlign: 'center' },
  arrowText: { fontSize: 13, fontWeight: 400, textAlign: 'center' },
  draftNote: { marginTop: 10, fontSize: 11, fontWeight: 700 },
})

const W = { no: 28, arrow: 26, cntr: 183 }

export type CustomerTransferPdfProps = {
  yard: YardHeader
  date: string
  customerName: string
  pairs: { laden: string; empty: string }[]
  /** Draft preview: same layout as confirmed PDF, with (草稿) + note under the table. */
  draft?: boolean
}

export function CustomerTransferPdf({
  yard,
  date,
  customerName,
  pairs,
  draft = false,
}: CustomerTransferPdfProps) {
  const email = primaryEmail(yard.email) || `${yard.code.toLowerCase()}@dragoncontainer.com.hk`
  const rows = pairs.filter((p) => p.laden || p.empty)

  return (
    <Document
      title={`${customerName}過貨資料${draft ? '(草稿)' : ''} ${date} ${yard.code}`}
      author="港龍貨櫃"
    >
      <Page size="A4" style={s.page}>
        <View style={s.letterhead}>
          <Text style={s.company}>港龍貨櫃服務有限公司</Text>
          <Text style={s.en}>DRAGON CONTAINER SERVICES LTD.</Text>
          {yard.address ? <Text style={s.address}>{yard.address}</Text> : null}
          <View style={s.contactLine}>
            <Text style={s.contactText}>E-mail : {email}</Text>
          </View>
          <View style={s.contactLine}>
            <Text style={s.contactText}>電話: {yard.tel || ''}</Text>
            <View style={s.contactGap} />
            <Text style={s.contactText}>FAX: {yard.fax || ''}</Text>
          </View>
        </View>

        <View style={s.infoBlock}>
          <Text style={s.subject}>{draft ? '過貨資料(草稿)' : '過貨資料'}</Text>
          <View style={s.subjectSpacer} />
          <View style={s.infoLine}>
            <Text style={s.infoLabel}>公司名:</Text>
            <Text style={s.infoValue}>{customerName}</Text>
          </View>
          <View style={s.infoLine}>
            <Text style={s.infoLabel}>場地:</Text>
            <Text style={s.infoValue}>{yard.name}</Text>
          </View>
          <View style={s.infoLine}>
            <Text style={s.infoLabel}>日期:</Text>
            <Text style={s.infoValue}>
              {fmtDate(date)}（{fmtWeekday(date)}）
            </Text>
          </View>
        </View>

        <View style={s.tableWrap}>
          <View style={s.headRow}>
            <View style={[s.headCell, { width: W.no }]}>
              <Text style={s.headText}> </Text>
            </View>
            <View style={[s.headCell, { width: W.cntr }]}>
              <Text style={s.headText}>原櫃櫃號</Text>
            </View>
            <View style={[s.headCell, { width: W.arrow }]}>
              <Text style={s.headText}> </Text>
            </View>
            <View style={[s.headCellLast, { width: W.cntr }]}>
              <Text style={s.headText}>轉櫃櫃號</Text>
            </View>
          </View>
          {rows.map((pair, i) => (
            <View key={`${pair.laden}-${pair.empty}-${i}`} style={s.tr} wrap={false}>
              <View style={[s.cell, { width: W.no }]}>
                <Text style={s.noText}>{String(i + 1)}</Text>
              </View>
              <View style={[s.cell, { width: W.cntr }]}>
                <Text style={s.cntrText}>{pair.laden}</Text>
              </View>
              <View style={[s.cell, { width: W.arrow }]}>
                <Text style={s.arrowText}>→</Text>
              </View>
              <View style={[s.cellLast, { width: W.cntr }]}>
                <Text style={s.cntrText}>{pair.empty}</Text>
              </View>
            </View>
          ))}
        </View>

        {draft ? (
          <Text style={s.draftNote}>※ 呢份係未確認草稿，正式對外請確認後再用</Text>
        ) : null}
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
