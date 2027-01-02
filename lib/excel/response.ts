export function excelResponse(xml: string, fileName: string) {
  const name = fileName.endsWith('.xls') ? fileName : `${fileName}.xls`
  const body = Buffer.from(xml, 'utf8')
  return new Response(body, {
    headers: {
      'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}

function esc(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function spreadsheetXml(
  sheetName: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
  caption?: string | null,
) {
  const headerCells = headers.map((h) => `<Cell><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')
  const captionRow = caption
    ? `<Row><Cell><Data ss:Type="String">${esc(caption)}</Data></Cell></Row>\n`
    : ''
  const body = rows
    .map((row) => {
      const cells = row
        .map((cell) => {
          if (cell === null || cell === undefined || cell === '') {
            return '<Cell><Data ss:Type="String"></Data></Cell>'
          }
          if (typeof cell === 'number' && Number.isFinite(cell)) {
            return `<Cell><Data ss:Type="Number">${cell}</Data></Cell>`
          }
          return `<Cell><Data ss:Type="String">${esc(String(cell))}</Data></Cell>`
        })
        .join('')
      return `<Row>${cells}</Row>`
    })
    .join('\n')

  return `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Worksheet ss:Name="${esc(sheetName.slice(0, 31))}">
  <Table>
   ${captionRow}<Row>${headerCells}</Row>
${body}
  </Table>
 </Worksheet>
</Workbook>`
}
