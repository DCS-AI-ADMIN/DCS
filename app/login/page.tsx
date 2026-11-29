import { redirect } from 'next/navigation'
import { AuthFrame } from '@/components/auth/auth-frame'
import { LoginForm } from '@/components/auth/login-form'
import { Button } from '@/components/ui/button'
import { getSession } from '@/lib/auth'
import { signOut } from '@/lib/auth-actions'
import { createAdminClient } from '@/lib/supabase/admin'

export const metadata = { title: '登入｜港龍貨櫃' }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; setup?: string }>
}) {
  const { error, setup } = await searchParams

  const admin = createAdminClient()
  const { count } = await admin.from('profiles').select('user_id', { count: 'exact', head: true })
  if (count === 0) redirect('/setup')

  const session = await getSession()
  const inactive = session && (!session.role || !session.profile?.is_active)
  if (session && !inactive) redirect('/')

  return (
    <AuthFrame title="登入" description="用管理員發畀你嘅用戶名稱同密碼登入。">
      {setup === 'done' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">
          管理員帳號已建立，請登入。
        </p>
      )}
      {error === 'callback' && (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          登入連結無效或者已過期。
        </p>
      )}
      {inactive ? (
        <div className="flex flex-col gap-4">
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm leading-relaxed text-destructive">
            你嘅帳號未啟用或者未設定角色，請聯絡管理員。
          </p>
          <form action={signOut}>
            <Button type="submit" variant="outline" className="w-full">
              登出
            </Button>
          </form>
        </div>
      ) : (
        <LoginForm />
      )}
    </AuthFrame>
  )
}
