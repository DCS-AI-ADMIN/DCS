import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import { PDF_FONT } from '@/lib/pdf/fonts'
import { customerReadingText, type CustomerHeader, type CustomerSheetRow, type YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'
const ROWS_PER_PAGE = 30

const s = StyleSheet.create({
  page: { fontFamily: PDF_FONT, fontSize: 9, color: INK, paddingTop: 28, paddingBottom: 36, paddingHorizontal: 28 },
  letterhead: { borderBottomWidth: 1.5, borderColor: INK, paddingBottom: 8, marginBottom: 12 },
  company: { fontSize: 16, fontWeight: 700 },
  contact: { fontSize: 8, color: MUTED, marginTop: 3, lineHeight: 1.4 },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 },
  title: { fontSize: 13, fontWeight: 700 },
  customerName: { fontSize: 15, fontWeight: 700, marginTop: 4 },
  meta: { fontSize: 9, lineHeight: 1.5 },
  metaLabel: { color: MUTED },
  table: { borderTopWidth: 0.75, borderLeftWidth: 0.75, borderColor: RULE },
  tr: { flexDirection: 'row' },
  th: { backgroundColor: HEAD_BG, fontWeight: 700 },
  cell: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE, paddingVertical: 3, paddingHorizontal: 2, justifyContent: 'center' },
  center: { textAlign: 'center' },
  footer: {
    position: 'absolute',
    bottom: 16,
    left: 28,
    right: 28,
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontSize: 7,
    color: MUTED,
  },
})

function chunkRows<T>(rows: T[], size: number) {
  if (rows.length === 0) return [[]] as T[][]
  const pages: T[][] = []
  for (let i = 0; i < rows.length; i += size) pages.push(rows.slice(i, i + size))
  return pages
}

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
  const pages = chunkRows(rows, ROWS_PER_PAGE)
  const metaW = { entry: 54, set: 36, exit: 54 }

  return (
    <Document title={`${customer.short_code ?? customer.name} ${date}`} author="港龍貨櫃">
      {pages.map((pageRows, pageIndex) => (
        <Page key={pageIndex} size="A4" style={s.page}>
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
              <Text style={s.customerName}>{customer.name}</Text>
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
              <View style={[s.cell, { width: 20 }]}>
                <Text style={s.center}>#</Text>
              </View>
              <View style={[s.cell, { width: showPo ? 68 : 78 }]}>
                <Text style={s.center}>櫃號</Text>
              </View>
              {showPo ? (
                <View style={[s.cell, { width: 46 }]}>
                  <Text style={s.center}>P.O</Text>
                </View>
              ) : null}
              <View style={[s.cell, { width: metaW.entry }]}>
                <Text style={s.center}>入場日期</Text>
              </View>
              <View style={[s.cell, { width: metaW.exit }]}>
                <Text style={s.center}>離場時間</Text>
              </View>
              <View style={[s.cell, { width: metaW.set }]}>
                <Text style={[s.center, { fontSize: 7 }]}>SET POINT</Text>
              </View>
              {columns.map((c) => (
                <View key={c.key} style={[s.cell, { flex: 1, minWidth: 26 }]}>
                  <Text style={[s.center, { fontSize: 8 }]}>{c.label}</Text>
                </View>
              ))}
            </View>

            {pageRows.map((row, i) => {
              const rowNo = pageIndex * ROWS_PER_PAGE + i + 1
              const exitText = row.exit_time_display || row.exit_display || ''
              return (
                <View key={row.container_no} style={s.tr} wrap={false}>
                  <View style={[s.cell, { width: 20 }]}>
                    <Text style={s.center}>{rowNo}</Text>
                  </View>
                  <View style={[s.cell, { width: showPo ? 68 : 78 }]}>
                    <Text style={{ fontWeight: 700 }}>{row.container_no}</Text>
                  </View>
                  {showPo ? (
                    <View style={[s.cell, { width: 46 }]}>
                      <Text style={s.center}>{row.po ?? ''}</Text>
                    </View>
                  ) : null}
                  <View style={[s.cell, { width: metaW.entry }]}>
                    <Text style={[s.center, { fontSize: 8 }]}>{row.entry_display ?? ''}</Text>
                  </View>
                  <View style={[s.cell, { width: metaW.exit }]}>
                    <Text style={[s.center, { fontSize: 8 }]}>{exitText}</Text>
                  </View>
                  <View style={[s.cell, { width: metaW.set }]}>
                    <Text style={s.center}>{row.set_point == null ? '' : row.set_point.toFixed(1)}</Text>
                  </View>
                  {columns.map((c) => (
                    <View key={c.key} style={[s.cell, { flex: 1, minWidth: 26 }]}>
                      <Text style={[s.center, { fontSize: 8 }]}>{customerReadingText(row.readings?.[c.key])}</Text>
                    </View>
                  ))}
                </View>
              )
            })}
          </View>

          <View style={s.footer} fixed>
            <Text>溫度單位：攝氏 °C</Text>
            <Text render={({ pageNumber, totalPages }) => `第 ${pageNumber} / ${totalPages} 頁`} />
          </View>
        </Page>
      ))}
    </Document>
  )
}
