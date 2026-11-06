'use server'

import { revalidatePath } from 'next/cache'
import { requireRole, type AppRole } from '@/lib/auth'
import { createAdminClient } from '@/lib/supabase/admin'

export type UserFormState = { error?: string; ok?: string }

const ROLES: AppRole[] = ['admin', 'staff', 'readonly']

async function parseCommon(formData: FormData) {
  const displayName = String(formData.get('display_name') ?? '').trim()
  const role = String(formData.get('role') ?? '') as AppRole
  const yardCodesRaw = formData.getAll('yard_codes').map(String)
  const defaultYardRaw = String(formData.get('default_yard') ?? '')

  const admin = createAdminClient()
  const { data: yards } = await admin.from('yards').select('code')
  const valid = new Set((yards ?? []).map((y) => y.code as string))
  const yardCodes = yardCodesRaw.filter((c) => valid.has(c))
  const defaultYard = yardCodes.includes(defaultYardRaw) ? defaultYardRaw : (yardCodes[0] ?? null)

  return { displayName, role, yardCodes, defaultYard, admin }
}

export async function createUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  await requireRole('admin')
  const email = String(formData.get('email') ?? '').trim().toLowerCase()
  const password = String(formData.get('password') ?? '')
  const { displayName, role, yardCodes, defaultYard, admin } = await parseCommon(formData)

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: '請輸入有效電郵。' }
  if (!displayName) return { error: '請輸入顯示名稱。' }
  if (!ROLES.includes(role)) return { error: '請揀角色。' }
  if (password.length < 8) return { error: '初始密碼最少 8 個字元。' }
  if (role !== 'admin' && yardCodes.length === 0) return { error: '員工同只讀帳號最少要分配一個場。' }

  const { error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: { role },
    user_metadata: { display_name: displayName, yard_codes: yardCodes, default_yard: defaultYard },
  })

  if (error) {
    console.error('[users] create failed', error.code, error.status)
    if (error.code === 'email_exists' || error.status === 422) return { error: '呢個電郵已經有帳號。' }
    if (error.code === 'weak_password') return { error: '密碼強度不足。' }
    return { error: '建立帳號失敗，請再試。' }
  }

  revalidatePath('/settings/users')
  return { ok: `已建立 ${displayName}` }
}

export async function updateUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const session = await requireRole('admin')
  const userId = String(formData.get('user_id') ?? '')
  const isActive = formData.get('is_active') === 'on'
  const newPassword = String(formData.get('new_password') ?? '')
  const { displayName, role, yardCodes, defaultYard, admin } = await parseCommon(formData)

  if (!userId) return { error: '缺少用戶。' }
  if (!displayName) return { error: '請輸入顯示名稱。' }
  if (!ROLES.includes(role)) return { error: '請揀角色。' }
  if (role !== 'admin' && yardCodes.length === 0) return { error: '員工同只讀帳號最少要分配一個場。' }
  if (newPassword && newPassword.length < 8) return { error: '新密碼最少 8 個字元。' }

  if (userId === session.user.id && (role !== 'admin' || !isActive)) {
    return { error: '唔可以降低或者停用自己嘅管理員帳號。' }
  }

  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { role },
    ban_duration: isActive ? 'none' : '876000h',
    ...(newPassword ? { password: newPassword } : {}),
  })
  if (authError) {
    console.error('[users] auth update failed', authError.code, authError.status)
    return { error: '更新帳號失敗，請再試。' }
  }

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      display_name: displayName,
      yard_codes: yardCodes,
      default_yard: defaultYard,
      is_active: isActive,
    })
    .eq('user_id', userId)
  if (profileError) {
    console.error('[users] profile update failed', profileError.code)
    return { error: '更新資料失敗，請再試。' }
  }

  revalidatePath('/settings/users')
  return { ok: '已儲存' }
}
