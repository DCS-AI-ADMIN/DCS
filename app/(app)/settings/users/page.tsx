import { CreateUserForm } from '@/components/users/create-user-form'
import { UserRow, type ManagedUser } from '@/components/users/user-row'
import { requireRole, type AppRole } from '@/lib/auth'
import { listUsersWithMailSmtp } from '@/lib/mail/credentials'
import { getUserMailSmtpMeta } from '@/lib/mail/user-smtp'
import { createAdminClient } from '@/lib/supabase/admin'
import { isPlaceholderEmail } from '@/lib/username'

export const metadata = { title: '用戶管理｜港龍貨櫃' }

export default async function UsersPage() {
  const session = await requireRole('admin')
  const admin = createAdminClient()

  const [{ data: authData }, { data: profiles }, { data: yards }] = await Promise.all([
    admin.auth.admin.listUsers({ perPage: 200 }),
    admin.from('profiles').select('user_id, username, display_name, yard_codes, default_yard, is_active'),
    admin.from('yards').select('code, name').order('sort_order'),
  ])

  const authUsers = authData?.users ?? []
  const userIds = authUsers.map((u) => u.id)
  const [mailSmtpIds, smtpMeta] = await Promise.all([
    listUsersWithMailSmtp(userIds),
    getUserMailSmtpMeta(userIds),
  ])

  const profileMap = new Map((profiles ?? []).map((p) => [p.user_id as string, p]))
  const users: ManagedUser[] = authUsers
    .map((u) => {
      const p = profileMap.get(u.id)
      return {
        id: u.id,
        username: (p?.username as string | null) ?? '',
        email: isPlaceholderEmail(u.email) ? '' : (u.email ?? ''),
        role: (u.app_metadata?.role ?? 'readonly') as AppRole,
        displayName: (p?.display_name as string) ?? u.email ?? '',
        yardCodes: (p?.yard_codes as string[]) ?? [],
        defaultYard: (p?.default_yard as string | null) ?? null,
        isActive: (p?.is_active as boolean) ?? false,
        lastSignInAt: u.last_sign_in_at ?? null,
        hasMailSmtp: mailSmtpIds.has(u.id),
        smtpEmail: smtpMeta.get(u.id)?.smtpEmail ?? '',
      }
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'zh-Hant'))

  const yardOptions = (yards ?? []).map((y) => ({ code: y.code as string, name: y.name as string }))

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">用戶管理</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          管理員可以睇同改全部場；員工可以喺分配咗嘅場輸入紀錄；只讀只可以睇。每位用戶可設定
          Google 寄件電郵＋16 位 App Password；埋數／寄件會用呢組寄出（未設定則用系統 GMAIL 環境變數）。
        </p>
      </header>

      <section aria-labelledby="new-user" className="flex flex-col gap-3">
        <h2 id="new-user" className="text-base font-bold">
          新增用戶
        </h2>
        <CreateUserForm yards={yardOptions} />
      </section>

      <section aria-labelledby="user-list" className="flex flex-col gap-3">
        <h2 id="user-list" className="text-base font-bold">
          現有用戶（{users.length}）
        </h2>
        <ul className="flex flex-col gap-3">
          {users.map((u) => (
            <li key={u.id}>
              <UserRow user={u} yards={yardOptions} isSelf={u.id === session.user.id} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
