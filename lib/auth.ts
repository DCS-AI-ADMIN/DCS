import 'server-only'
import { cache } from 'react'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

export type AppRole = 'admin' | 'staff' | 'readonly'

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: '管理員',
  staff: '員工',
  readonly: '只讀',
}

export type Yard = {
  code: string
  name: string
  sort_order: number
  modules: string[]
  is_active: boolean
}

export type Profile = {
  user_id: string
  username: string | null
  display_name: string
  yard_codes: string[]
  default_yard: string | null
  is_active: boolean
}

export const getSession = cache(async () => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const role = (user.app_metadata?.role ?? null) as AppRole | null
  const { data: profile } = await supabase
    .from('profiles')
    .select('user_id, username, display_name, yard_codes, default_yard, is_active')
    .eq('user_id', user.id)
    .maybeSingle<Profile>()

  return { user, role, profile }
})

export async function requireUser() {
  const session = await getSession()
  if (!session) redirect('/login')
  if (!session.role || !session.profile?.is_active) redirect('/login?error=inactive')
  return { ...session, role: session.role, profile: session.profile }
}

export async function requireRole(...roles: AppRole[]) {
  const session = await requireUser()
  if (!roles.includes(session.role)) redirect('/')
  return session
}

export const getAccessibleYards = cache(async () => {
  const session = await requireUser()
  const supabase = await createClient()
  const { data } = await supabase
    .from('yards')
    .select('code, name, sort_order, modules, is_active')
    .eq('is_active', true)
    .order('sort_order')
    .returns<Yard[]>()

  const yards = data ?? []
  if (session.role === 'admin') return yards
  return yards.filter((y) => session.profile.yard_codes.includes(y.code))
})

export function canWrite(role: AppRole) {
  return role === 'admin' || role === 'staff'
}
