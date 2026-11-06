import { redirect } from 'next/navigation'
import { NoYardNotice } from '@/components/shell/no-yard-notice'
import { getAccessibleYards, requireUser } from '@/lib/auth'

export default async function HomePage() {
  const session = await requireUser()
  const yards = await getAccessibleYards()
  const target =
    yards.find((y) => y.code === session.profile.default_yard)?.code ?? yards[0]?.code

  if (!target) return <NoYardNotice />
  redirect(`/${target}/fridge`)
}
