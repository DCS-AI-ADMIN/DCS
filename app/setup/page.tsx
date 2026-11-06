import { redirect } from 'next/navigation'
import { AuthFrame } from '@/components/auth/auth-frame'
import { SetupForm } from '@/components/auth/setup-form'
import { createAdminClient } from '@/lib/supabase/admin'

export const metadata = { title: '建立首個管理員｜港龍貨櫃' }

export default async function SetupPage() {
  const admin = createAdminClient()
  const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true })
  if ((count ?? 0) > 0) redirect('/login')

  return (
    <AuthFrame
      title="建立首個管理員"
      description="系統未有任何用戶。呢個帳號會有全部權限，同時可以管理 K 場同 T 場。建立後呢頁會自動關閉。"
    >
      <SetupForm />
    </AuthFrame>
  )
}
