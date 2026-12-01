import 'server-only'
import { notFound } from 'next/navigation'
import { getAccessibleYards } from '@/lib/auth'
import { yardHasModule, type YardModule } from '@/lib/yard-modules'

export type { YardModule } from '@/lib/yard-modules'
export { NAV_MODULE, yardHasModule } from '@/lib/yard-modules'

export async function getYardOrNotFound(params: Promise<{ yard: string }>) {
  const { yard } = await params
  const yards = await getAccessibleYards()
  const found = yards.find((y) => y.code === yard)
  if (!found) notFound()
  return found
}

export async function requireYardModule(params: Promise<{ yard: string }>, module: YardModule) {
  const yard = await getYardOrNotFound(params)
  if (!yardHasModule(yard, module)) notFound()
  return yard
}
