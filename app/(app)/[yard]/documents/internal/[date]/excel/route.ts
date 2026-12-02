import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { buildInternalFridgeExcel } from '@/lib/excel/fridge-sheets'
import { excelResponse } from '@/lib/excel/response'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ yard: string; date: string }> }) {
  const { yard, date } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  if (!yards.some((y) => y.code === yard)) return new Response('冇權限', { status: 403 })

  const rendered = await buildInternalFridgeExcel(yard, date)
  if (!rendered) return new Response('搵唔到當日雪櫃表', { status: 404 })
  return excelResponse(rendered.xml, rendered.displayName)
}
