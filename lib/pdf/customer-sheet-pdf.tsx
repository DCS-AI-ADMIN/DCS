import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import { PDF_FONT } from '@/lib/pdf/fonts'
import { customerReadingText, type CustomerHeader, type CustomerSheetRow, type YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'

const s = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, color: INK, paddingTop: 32, paddingBottom: 40, paddingHorizontal: 32 },
  letterhead: { borderBottomWidth: 1.5, borderColor: INK, paddingBottom: 8, marginBottom: 12 },
  company: { fontSize: 16, fontWeight: 700 },
  contact: { fontSize: 8, color: MUTED, marginTop: 3, lineHeight: 1.4 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 },
  title: { fontSize: 13, fontWeight: 700 },
  meta: { fontSize: 9, lineHeight: 1.5 },
  metaLabel: { color: MUTED },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: HEAD_BG, fontWeight: 700 },
  cell: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE, paddingVertical: 4, paddingHorizontal: 3, justifyContent: 'center' },
  center: { textAlign: 'center' },
  footer: { position: 'absolute', bottom: 18, left: 32, right: 32, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7, color: MUTED },
})

export function CustomerSheetPdf({
  yard,
  date,
  customer,
  columns,
  rows,
}: {
  yard: YardHeader
  date: string
  customer: CustomerHeader
  columns: { key: string; label: string }[]
  rows: CustomerSheetRow[]
}) {
  const contact = [
    yard.address,
    [yard.tel && `電話 ${yard.tel}`, yard.fax && `傳真 ${yard.fax}`, yard.email].filter(Boolean).join('　'),
  ].filter(Boolean)
  const showPo = customer.po_required

  return (
    <Document title={`${customer.short_code ?? customer.name} ${date}`} author="港龍貨櫃">
      <Page size="A4" style={s.page}>
        <View style={s.letterhead}>
          <Text style={s.company}>港龍貨櫃 · {yard.name}</Text>
          {contact.map((line) => (
            <Text key={line} style={s.contact}>
              {line}
            </Text>
          ))}
        </View>

        <View style={s.titleRow}>
          <View>
            <Text style={s.title}>{customer.doc_title || '雪櫃溫度記錄表'}</Text>
            <Text style={s.meta}>
              <Text style={s.metaLabel}>客戶：</Text>
              {customer.name}
            </Text>
          </View>
          <View>
            <Text style={s.meta}>
              <Text style={s.metaLabel}>日期：</Text>
              {fmtDate(date)}（{fmtWeekday(date)}）
            </Text>
            <Text style={s.meta}>
              <Text style={s.metaLabel}>櫃數：</Text>
              {rows.length}
            </Text>
          </View>
        </View>

        <View style={s.table}>
          <View style={[s.tr, s.th]} fixed>
            <View style={[s.cell, { width: 22 }]}>
              <Text style={s.center}>#</Text>
            </View>
            <View style={[s.cell, { width: showPo ? 78 : 90 }]}>
              <Text style={s.center}>櫃號</Text>
            </View>
            {showPo ? (
              <View style={[s.cell, { width: 54 }]}>
                <Text style={s.center}>P.O</Text>
              </View>
            ) : null}
            {columns.map((c) => (
              <View key={c.key} style={[s.cell, { flex: 1 }]}>
                <Text style={s.center}>{c.label}</Text>
              </View>
            ))}
            <View style={[s.cell, { width: 52 }]}>
              <Text style={s.center}>最後溫度</Text>
            </View>
          </View>

          {rows.map((row, i) => (
            <View key={row.container_no} style={s.tr} wrap={false}>
              <View style={[s.cell, { width: 22 }]}>
                <Text style={s.center}>{i + 1}</Text>
              </View>
              <View style={[s.cell, { width: showPo ? 78 : 90 }]}>
                <Text style={{ fontWeight: 700 }}>{row.container_no}</Text>
              </View>
              {showPo ? (
                <View style={[s.cell, { width: 54 }]}>
                  <Text style={s.center}>{row.po ?? ''}</Text>
                </View>
              ) : null}
              {columns.map((c) => (
                <View key={c.key} style={[s.cell, { flex: 1 }]}>
                  <Text style={s.center}>{customerReadingText(row.readings?.[c.key])}</Text>
                </View>
              ))}
              <View style={[s.cell, { width: 52 }]}>
                <Text style={s.center}>{customerReadingText(row.readings?._last)}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={s.footer} fixed>
          <Text>溫度單位：攝氏 °C</Text>
          <Text render={({ pageNumber, totalPages }) => `第 ${pageNumber} / ${totalPages} 頁`} />
        </View>
      </Page>
    </Document>
  )
}
