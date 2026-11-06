import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { currentSlotParam, resolveDefaultDate } from '@/lib/fridge'
import { getYardOrNotFound } from '@/lib/yard'

export default async function ReadingsIndex({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  await requireUser()
  const yard = await getYardOrNotFound(params)
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const slot = await currentSlotParam(yard.code, date)
  redirect(slot ? `/${yard.code}/readings/${date}/${slot}` : `/${yard.code}/fridge?date=${date}`)
}
