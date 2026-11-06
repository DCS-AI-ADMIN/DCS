import { notFound } from 'next/navigation'
import { getAccessibleYards } from '@/lib/auth'

export default async function YardLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ yard: string }>
}) {
  const { yard } = await params
  const yards = await getAccessibleYards()
  if (!yards.some((y) => y.code === yard)) notFound()
  return children
}
