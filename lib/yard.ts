import 'server-only'
import { notFound } from 'next/navigation'
import { getAccessibleYards } from '@/lib/auth'

export async function getYardOrNotFound(params: Promise<{ yard: string }>) {
  const { yard } = await params
  const yards = await getAccessibleYards()
  const found = yards.find((y) => y.code === yard)
  if (!found) notFound()
  return found
}
