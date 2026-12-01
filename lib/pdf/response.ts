export function pdfResponse(buffer: Buffer | Uint8Array, fileName: string, download: boolean) {
  const name = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`
  return new Response(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
