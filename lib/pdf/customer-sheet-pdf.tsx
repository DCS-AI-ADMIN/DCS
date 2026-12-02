import 'server-only'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { PDF_FONT } from '@/lib/pdf/fonts'
import { fmtDdMmYyyy } from '@/lib/pdf/legacy-format'
import { customerReadingText, type CustomerHeader, type CustomerSheetRow, type YardHeader } from '@/lib/pdf/data'

/** Match legacy 客戶雪櫃表 letterhead + wording (存倉時間／存倉日期／貨櫃號碼／set temp／走櫃時間). */
const INK = '#000000'
const ROWS_PER_PAGE = 25

const s = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT,
    fontSize: 9,
    fontWeight: 700,
    color: INK,
    paddingTop: 14,
    paddingBottom: 22,
    paddingHorizontal: 20,
  },
  letterhead: { alignItems: 'center', marginBottom: 4 },
  company: { fontSize: 16, fontWeight: 700, textAlign: 'center' },
  en: { fontSize: 10, fontWeight: 700, textAlign: 'center', marginTop: 1 },
  contact: { fontSize: 7.5, textAlign: 'center', marginTop: 1 },
  metaBlock: { marginTop: 3, marginBottom: 2 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 1 },
  metaLeft: { flexDirection: 'row', alignItems: 'baseline', marginBottom: 1 },
  metaLabel: { fontSize: 9, fontWeight: 700, width: 40 },
  metaValue: { fontSize: 9, fontWeight: 700 },
  metaDate: { fontSize: 9, fontWeight: 700 },
  subtitle: { fontSize: 9, fontWeight: 700, marginTop: 2, marginBottom: 2, textDecoration: 'underline' },
  table: { borderTopWidth: 1, borderLeftWidth: 1, borderColor: INK },
  tr: { flexDirection: 'row' },
  cell: {
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: INK,
    paddingVertical: 1,
    paddingHorizontal: 1,
    justifyContent: 'center',
    minHeight: 14,
  },
  headText: { fontSize: 7.5, fontWeight: 700, textAlign: 'center' },
  bodyText: { fontSize: 8.5, fontWeight: 700, textAlign: 'center' },
  footer: {
    position: 'absolute',
    bottom: 10,
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    fontSize: 8,
    fontWeight: 700,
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
  const customerEmail = (customer.emails ?? []).find(Boolean) || ''
  const pages = chunkRows(rows, ROWS_PER_PAGE)
  const W = { no: 22, storeTime: 44, storeDate: 54, container: 86, set: 36, exit: 44 }

  return (
    <Document title={`${customer.name} ${date}`} author="港龍貨櫃">
      {pages.map((pageRows, pageIndex) => (
        <Page key={pageIndex} size="A4" style={s.page}>
          <View style={s.letterhead}>
            <Text style={s.company}>港龍貨櫃服務有限公司</Text>
            <Text style={s.en}>DRAGON CONTAINER SERVICES LTD.</Text>
            <Text style={s.contact}>http ://www.dragoncontainer.com     E-mail : ac@dragoncontainer.com.hk</Text>
            <Text style={s.contact}>
              電話:{yard.tel || '2744 3811'} 傳真:{yard.fax || '2744 3812'}
            </Text>
            {yard.address ? <Text style={s.contact}>地址: {yard.address}</Text> : null}
            <Text style={s.contact}>
              ({yard.code}-場)E-mail: {yard.email || `${yard.code.toLowerCase()}@dragoncontainer.com.hk`}
            </Text>
          </View>

          <View style={s.metaBlock}>
            <View style={s.metaRow}>
              <View style={s.metaLeft}>
                <Text style={s.metaLabel}>TO:</Text>
                <Text style={s.metaValue}>{customer.doc_title || customer.name}</Text>
              </View>
              <Text style={s.metaDate}>日期: {fmtDdMmYyyy(date)}</Text>
            </View>
            <View style={s.metaLeft}>
              <Text style={s.metaLabel}>FROM:</Text>
              <Text style={s.metaValue}>{yard.name}</Text>
            </View>
            <View style={s.metaLeft}>
              <Text style={s.metaLabel}>FAX:</Text>
              <Text style={s.metaValue}>{customer.fax || ''}</Text>
            </View>
            <View style={s.metaLeft}>
              <Text style={s.metaLabel}>Email:</Text>
              <Text style={s.metaValue}>{customerEmail}</Text>
            </View>
          </View>

          <Text style={s.subtitle}>以下櫃號於 / 打凍溫度</Text>

          <View style={s.table}>
            <View style={s.tr} fixed>
              <HeadCell width={W.no} text="no" />
              <HeadCell width={W.storeTime} text="存倉時間" />
              <HeadCell width={W.storeDate} text="存倉日期" />
              <HeadCell width={W.container} text="貨櫃號碼" />
              <HeadCell width={W.set} text="set temp" />
              {columns.map((c) => (
                <View key={c.key} style={[s.cell, { flex: 1, minWidth: 28 }]}>
                  <Text style={s.headText}>{c.label}</Text>
                </View>
              ))}
              <HeadCell width={W.exit} text="走櫃時間" />
            </View>

            {pageRows.map((row, i) => {
              const rowNo = pageIndex * ROWS_PER_PAGE + i + 1
              return (
                <View key={row.container_no} style={s.tr} wrap={false}>
                  <BodyCell width={W.no} text={String(rowNo)} />
                  <BodyCell width={W.storeTime} text={row.entry_time_display ?? ''} />
                  <BodyCell width={W.storeDate} text={row.entry_display ?? ''} />
                  <BodyCell width={W.container} text={row.container_no} />
                  <BodyCell width={W.set} text={row.set_point == null ? '' : String(row.set_point)} />
                  {columns.map((c) => (
                    <View key={c.key} style={[s.cell, { flex: 1, minWidth: 28 }]}>
                      <Text style={s.bodyText}>{customerReadingText(row.readings?.[c.key])}</Text>
                    </View>
                  ))}
                  <BodyCell width={W.exit} text={row.exit_time_display ?? ''} />
                </View>
              )
            })}
          </View>

          <View style={s.footer} fixed>
            <Text render={({ pageNumber, totalPages }) => `P.${pageNumber}/${totalPages}`} />
          </View>
        </Page>
      ))}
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
