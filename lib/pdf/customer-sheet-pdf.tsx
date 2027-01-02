import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { fmtDate, fmtWeekday } from '@/lib/dates'
import { PDF_FONT } from '@/lib/pdf/fonts'
import { isCustomerStatusAlert } from '@/lib/customer-sheet-status'
import { customerReadingText, type CustomerHeader, type CustomerSheetRow, type YardHeader } from '@/lib/pdf/data'

const INK = '#1f2328'
const MUTED = '#5b6470'
const RULE = '#9aa3ad'
const HEAD_BG = '#e8edf2'
const ALERT = '#b42318'
const ROWS_PER_PAGE = 30

/** Keep a whole token on one line. Script breaks (e.g. "*" vs letters) must not gain a hyphen. */
const noHyphen = (word: string) => [{ string: word, hyphen: null }]

/** Shrink so the string stays inside the column. em is the glyph width relative to font size. */
function fitFontSize(text: string, colWidth: number, base: number, em: number) {
  if (!text) return base
  const avail = Math.max(8, colWidth - 6)
  if (text.length * base * em <= avail) return base
  return Math.max(2.5, Math.floor((avail / (text.length * em)) * 10) / 10)
}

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
  cell: { borderRightWidth: 0.75, borderBottomWidth: 0.75, borderColor: RULE, paddingVertical: 3, paddingHorizontal: 2, justifyContent: 'center', overflow: 'hidden' },
  center: { textAlign: 'center' },
  alert: { color: ALERT, fontWeight: 700 },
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
  asOfHint,
}: {
  yard: YardHeader
  date: string
  customer: CustomerHeader
  columns: { key: string; label: string }[]
  rows: CustomerSheetRow[]
  asOfHint?: string | null
}) {
  const contact = [
    yard.address,
    [yard.tel && `電話 ${yard.tel}`, yard.fax && `傳真 ${yard.fax}`, yard.contactEmail].filter(Boolean).join('　'),
  ].filter(Boolean)
  const showPo = customer.po_required
  const pages = chunkRows(rows, ROWS_PER_PAGE)
  const metaW = { entry: 70, set: 36, exit: 44 }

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
              {asOfHint ? (
                <Text style={s.meta}>
                  <Text style={s.metaLabel}>資料：</Text>
                  {asOfHint}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={s.table}>
            <View style={[s.tr, s.th]} fixed>
              <View style={[s.cell, { width: 20 }]}>
                <Text style={s.center}>#</Text>
              </View>
              <View style={[s.cell, { width: showPo ? 86 : 96 }]}>
                <Text style={s.center}>櫃號</Text>
              </View>
              {showPo ? (
                <View style={[s.cell, { width: 46 }]}>
                  <Text style={s.center}>P.O</Text>
                </View>
              ) : null}
              <View style={[s.cell, { width: metaW.entry }]}>
                <Text style={s.center}>入場</Text>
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
              const entryText = row.entry_pdf || row.entry_display || ''
              const containerW = showPo ? 86 : 96
              const poW = 46
              const po = row.po ?? ''
              return (
                <View key={row.container_no} style={s.tr} wrap={false}>
                  <View style={[s.cell, { width: 20 }]}>
                    <Text style={s.center}>{rowNo}</Text>
                  </View>
                  <View style={[s.cell, { width: containerW }]}>
                    <Text
                      hyphenationCallback={noHyphen}
                      style={[s.center, { fontWeight: 700, fontSize: fitFontSize(row.container_no, containerW, 9, 0.62) }]}
                    >
                      {row.container_no}
                    </Text>
                  </View>
                  {showPo ? (
                    <View style={[s.cell, { width: poW }]}>
                      <Text
                        hyphenationCallback={noHyphen}
                        style={[s.center, { fontSize: fitFontSize(po, poW, 9, 0.56) }]}
                      >
                        {po}
                      </Text>
                    </View>
                  ) : null}
                  <View style={[s.cell, { width: metaW.entry }]}>
                    <Text
                      hyphenationCallback={noHyphen}
                      wrap={false}
                      style={[s.center, { fontSize: fitFontSize(entryText, metaW.entry, 8, 0.72) }]}
                    >
                      {entryText}
                    </Text>
                  </View>
                  <View style={[s.cell, { width: metaW.exit }]}>
                    <Text
                      hyphenationCallback={noHyphen}
                      wrap={false}
                      style={[s.center, { fontSize: fitFontSize(exitText, metaW.exit, 8, 0.62) }]}
                    >
                      {exitText}
                    </Text>
                  </View>
                  <View style={[s.cell, { width: metaW.set }]}>
                    <Text style={s.center}>{row.set_point == null ? '' : row.set_point.toFixed(1)}</Text>
                  </View>
                  {columns.map((c) => {
                    const cell = row.readings?.[c.key]
                    const text = customerReadingText(cell)
                    return (
                      <View key={c.key} style={[s.cell, { flex: 1, minWidth: 26 }]}>
                        <Text
                          hyphenationCallback={noHyphen}
                          wrap={false}
                          style={[
                            s.center,
                            { fontSize: fitFontSize(text, 28, 8, 0.62) },
                            isCustomerStatusAlert(cell) ? s.alert : {},
                          ]}
                        >
                          {text}
                        </Text>
                      </View>
                    )
                  })}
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
