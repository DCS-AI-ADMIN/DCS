import 'server-only'
import path from 'node:path'
import { Font } from '@react-pdf/renderer'

export const PDF_FONT = 'NotoSansTC'

let registered = false

export function registerPdfFonts() {
  if (registered) return
  const dir = path.join(process.cwd(), 'fonts')
  Font.register({
    family: PDF_FONT,
    fonts: [
      { src: path.join(dir, 'NotoSansTC-Regular.otf'), fontWeight: 400 },
      { src: path.join(dir, 'NotoSansTC-Bold.otf'), fontWeight: 700 },
    ],
  })
  // CJK text has no spaces, so let every character be a break opportunity.
  Font.registerHyphenationCallback((word) =>
    /[\u3000-\u9fff\uff00-\uffef]/.test(word) ? Array.from(word).flatMap((c) => [c, '']) : [word],
  )
  registered = true
}
