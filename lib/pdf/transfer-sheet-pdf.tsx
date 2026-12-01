import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { CargoTransfer } from '@/lib/transfer-types'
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
  company: { fontSize: 14, fontWeight: 700 },
  en: { fontSize: 10, fontWeight: 700, marginTop: 2 },
  address: { fontSize: 9, color: MUTED, marginTop: 4, lineHeight: 1.4 },
  contactRow: { flexDirection: 'row', marginTop: 8, gap: 16 },
  contactMuted: { fontSize: 9, color: MUTED },
  toFrom: { marginTop: 16 },
  toFromLine: { flexDirection: 'row', marginBottom: 4 },
  label: { width: 48, color: MUTED },
  value: { fontWeight: 700 },
  title: { marginTop: 10, fontSize: 13, fontWeight: 700 },
  yardLine: { marginTop: 8, flexDirection: 'row' },
  table: { marginTop: 12, borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: '#f3f3f3', fontWeight: 700 },
  cell: {
    borderRightWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: RULE,
    paddingVertical: 5,
    paddingHorizontal: 4,
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
})

const W = { date: 90, no: 28, laden: 130, arrow: 28, empty: 130 }

function formatTransferDate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${m}月${d}日`
}

export type CustomerTransferPdfProps = {
  yard: YardHeader
  date: string
  customerName: string
  pairs: { laden: string; empty: string }[]
}

/** Client letterhead — 1 客戶 × 1 場 × 1 日 */
export function CustomerTransferPdf({ yard, date, customerName, pairs }: CustomerTransferPdfProps) {
  const contact = [
    yard.tel ? `電話: ${yard.tel}` : '電話:',
    yard.fax ? `FAX: ${yard.fax}` : null,
  ].filter(Boolean)

  // Pad a few empty rows like the Excel template
  const rows = [...pairs]
  while (rows.length < Math.max(12, pairs.length)) {
    rows.push({ laden: '', empty: '' })
  }

  return (
    <Document title={`${customerName}過貨資料 ${date} ${yard.code}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <Text style={s.company}>港龍貨櫃服務有限公司</Text>
        <Text style={s.en}>DRAGON CONTAINER SERVICES LTD.</Text>
        {yard.address ? <Text style={s.address}>{yard.address}</Text> : null}
        <Text style={s.address}>
          http :// www.dragoncontainer.com     E-mail : {yard.email || `${yard.code.toLowerCase()}@dragoncontainer.com.hk`}
        </Text>
        <View style={s.contactRow}>
          {contact.map((line) => (
            <Text key={line} style={s.contactMuted}>
              {line}
            </Text>
          ))}
        </View>

        <View style={s.toFrom}>
          <View style={s.toFromLine}>
            <Text style={s.label}>TO:</Text>
            <Text style={s.value}>{customerName}</Text>
          </View>
          <View style={s.toFromLine}>
            <Text style={s.label}>FROM:</Text>
            <Text style={s.value}>{yard.name}</Text>
          </View>
          <Text style={s.title}>過貨資料</Text>
          <View style={s.yardLine}>
            <Text style={s.label}>場地 :</Text>
            <Text style={s.value}>{yard.name}</Text>
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.tr, s.th]}>
            <View style={[s.cell, { width: W.date }]}>
              <Text style={s.center}>日期</Text>
            </View>
            <View style={[s.cell, { width: W.no }]}>
              <Text style={s.center}>#</Text>
            </View>
            <View style={[s.cell, { width: W.laden }]}>
              <Text style={s.center}>原櫃</Text>
            </View>
            <View style={[s.cell, { width: W.arrow }]}>
              <Text style={s.center}> </Text>
            </View>
            <View style={[s.cell, { flexGrow: 1 }]}>
              <Text style={s.center}>轉櫃櫃號</Text>
            </View>
          </View>
          {rows.map((pair, i) => (
            <View key={`${pair.laden}-${pair.empty}-${i}`} style={s.tr} wrap={false}>
              <View style={[s.cell, { width: W.date }]}>
                <Text style={s.center}>{i === 0 && pairs.length > 0 ? formatTransferDate(date) : ''}</Text>
              </View>
              <View style={[s.cell, { width: W.no }]}>
                <Text style={s.center}>{String(i + 1)}</Text>
              </View>
              <View style={[s.cell, { width: W.laden }]}>
                <Text style={s.center}>{pair.laden}</Text>
              </View>
              <View style={[s.cell, { width: W.arrow }]}>
                <Text style={s.center}>{pair.laden || pair.empty ? '→' : ''}</Text>
              </View>
              <View style={[s.cell, { flexGrow: 1 }]}>
                <Text style={s.center}>{pair.empty}</Text>
              </View>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  )
}

/** Internal day overview (all customers) — kept for ops preview. */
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
        <Text style={s.company}>港龍貨櫃 · {yard.name} 過貨表（內部）</Text>
        <Text style={s.address}>
          {date} · {transfers.length} 張
        </Text>
        {transfers.map((t) => (
          <View key={t.transfer_id} style={{ marginTop: 10 }}>
            <Text style={{ fontWeight: 700 }}>
              #{t.transfer_no} · {t.customer_name}
            </Text>
            {t.pairs.map((p) => (
              <Text key={p.id} style={{ marginTop: 2, fontSize: 9 }}>
                {p.pair_no}. {p.laden_container_no ?? '—'} → {p.empty_container_no ?? '—'}
              </Text>
            ))}
          </View>
        ))}
      </Page>
    </Document>
  )
}
