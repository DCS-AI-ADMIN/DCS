import { getAccessibleYards, getSession } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { buildTransferSheetExcel } from '@/lib/excel/transfer-sheet'
import { excelResponse } from '@/lib/excel/response'
import { yardHasModule } from '@/lib/yard-modules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(_request: Request, { params }: { params: Promise<{ yard: string; date: string }> }) {
  const { yard, date } = await params
  if (!ISO_DATE_RE.test(date)) return new Response('日期格式錯誤', { status: 400 })

  const session = await getSession()
  if (!session) return new Response('請先登入', { status: 401 })
  const yards = await getAccessibleYards()
  const access = yards.find((y) => y.code === yard)
  if (!access) return new Response('冇權限', { status: 403 })
  if (!yardHasModule(access, 'transfer')) return new Response('呢個場未開過貨', { status: 404 })

  const rendered = await buildTransferSheetExcel(yard, date)
  if (!rendered) return new Response('呢日未有過貨紀錄', { status: 404 })

  return excelResponse(rendered.xml, rendered.displayName)
}
