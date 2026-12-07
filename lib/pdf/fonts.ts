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
  // CJK has no spaces, so each character can break. Never insert a hyphen:
  // a private container number is split after "*" and the hyphen showed up as "*-".
  Font.registerHyphenationCallback((word) => {
    if (/[\u3000-\u9fff\uff00-\uffef]/.test(word)) {
      return Array.from(word).map((string) => ({ string, hyphen: null as const }))
    }
    return [{ string: word, hyphen: null }]
  })
  registered = true
}
