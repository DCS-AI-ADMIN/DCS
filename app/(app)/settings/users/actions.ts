'use server'

import { revalidatePath } from 'next/cache'
import { requireRole, type AppRole } from '@/lib/auth'
import {
  clearUserMailSmtp,
  normalizeSmtpAppPassword,
  updateUserMailSmtpEmail,
  upsertUserMailSmtp,
} from '@/lib/mail/user-smtp'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  EMAIL_RE,
  USERNAME_HINT,
  USERNAME_RE,
  isPlaceholderEmail,
  normalizeEmail,
  normalizeUsername,
  placeholderEmail,
} from '@/lib/username'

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
  const session = await requireRole('admin')
  const username = normalizeUsername(formData.get('username'))
  const emailInput = normalizeEmail(formData.get('email'))
  const password = String(formData.get('password') ?? '')
  const smtpEmailInput = normalizeEmail(formData.get('smtp_email'))
  const smtpAppPassword = normalizeSmtpAppPassword(String(formData.get('smtp_app_password') ?? ''))
  const { displayName, role, yardCodes, defaultYard, admin } = await parseCommon(formData)

  if (!USERNAME_RE.test(username)) return { error: USERNAME_HINT }
  if (emailInput && !EMAIL_RE.test(emailInput)) {
    return { error: '電郵格式唔啱，只可以用英文字母、數字同 . _ - + 符號；冇電郵可以留空。' }
  }
  if (smtpEmailInput && !EMAIL_RE.test(smtpEmailInput)) {
    return { error: '寄件電郵格式唔啱。' }
  }
  if (!displayName) return { error: '請輸入顯示名稱。' }
  if (!ROLES.includes(role)) return { error: '請揀角色。' }
  if (password.length < 8) return { error: '初始密碼最少 8 個字元。' }
  if (role !== 'admin' && yardCodes.length === 0) return { error: '員工同只讀帳號最少要分配一個場。' }
  if (smtpAppPassword && !(smtpEmailInput || emailInput)) {
    return { error: '要設定寄件 App Password，請先填「寄件電郵」（Google／Gmail 帳號）。' }
  }

  const { data: taken } = await admin
    .from('profiles')
    .select('user_id')
    .ilike('username', username.replace(/[\\%_]/g, '\\$&'))
    .maybeSingle()
  if (taken) return { error: '呢個用戶名稱已經有人用。' }

  const { data: created, error } = await admin.auth.admin.createUser({
    email: emailInput || placeholderEmail(username),
    password,
    email_confirm: true,
    app_metadata: { role },
    user_metadata: {
      username,
      display_name: displayName,
      yard_codes: yardCodes,
      default_yard: defaultYard,
    },
  })

  if (error) {
    console.error('[users] create failed', error.code, error.status)
    if (error.code === 'email_exists' || error.code === 'user_already_exists') {
      return { error: emailInput ? '呢個電郵已經有帳號。' : '呢個用戶名稱已經有人用。' }
    }
    if (error.code === 'weak_password') return { error: '密碼強度不足。' }
    if (error.code === 'validation_failed' || error.code === 'email_address_invalid') {
      return { error: '電郵格式唔啱，請檢查有冇全形字、空格或者中文字。' }
    }
    return { error: '建立帳號失敗，請再試。' }
  }

  if (smtpAppPassword && created.user?.id) {
    try {
      await upsertUserMailSmtp(
        admin,
        created.user.id,
        { smtpEmail: smtpEmailInput || emailInput, appPassword: smtpAppPassword },
        session.user.id,
      )
    } catch (err) {
      console.error('[users] smtp save failed', err)
      return {
        error:
          err instanceof Error
            ? `用戶已建立，但寄件設定失敗：${err.message}`
            : '用戶已建立，但寄件 App Password 儲存失敗，請再編輯儲存。',
      }
    }
  }

  revalidatePath('/settings/users')
  return { ok: `已建立 ${displayName}` }
}

export async function updateUser(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const session = await requireRole('admin')
  const userId = String(formData.get('user_id') ?? '')
  const isActive = formData.get('is_active') === 'on'
  const newPassword = String(formData.get('new_password') ?? '')
  const emailInput = normalizeEmail(formData.get('email'))
  const smtpEmailInput = normalizeEmail(formData.get('smtp_email'))
  const smtpAppPassword = normalizeSmtpAppPassword(String(formData.get('smtp_app_password') ?? ''))
  const clearSmtp = formData.get('clear_smtp_app_password') === 'on'
  const { displayName, role, yardCodes, defaultYard, admin } = await parseCommon(formData)

  if (!userId) return { error: '缺少用戶。' }
  if (!displayName) return { error: '請輸入顯示名稱。' }
  if (!ROLES.includes(role)) return { error: '請揀角色。' }
  if (role !== 'admin' && yardCodes.length === 0) return { error: '員工同只讀帳號最少要分配一個場。' }
  if (emailInput && !EMAIL_RE.test(emailInput)) {
    return { error: '電郵格式唔啱，只可以用英文字母、數字同 . _ - + 符號；冇電郵可以留空。' }
  }
  if (smtpEmailInput && !EMAIL_RE.test(smtpEmailInput)) {
    return { error: '寄件電郵格式唔啱。' }
  }
  if (newPassword && newPassword.length < 8) return { error: '新密碼最少 8 個字元。' }
  if (userId === session.user.id && (role !== 'admin' || !isActive)) {
    return { error: '唔可以降低或者停用自己嘅管理員帳號。' }
  }

  const [{ data: profile }, { data: authUser, error: getUserError }] = await Promise.all([
    admin.from('profiles').select('username').eq('user_id', userId).maybeSingle(),
    admin.auth.admin.getUserById(userId),
  ])
  if (getUserError || !authUser.user) {
    console.error('[users] get user failed', getUserError?.code, getUserError?.status)
    return { error: '搵唔到呢個用戶。' }
  }

  const username =
    normalizeUsername(profile?.username ?? null) ||
    normalizeUsername(authUser.user.user_metadata?.username ?? null) ||
    'user'
  const nextEmail = emailInput || placeholderEmail(username)
  const currentEmail = authUser.user.email ?? ''
  const emailChanged =
    emailInput !== (isPlaceholderEmail(currentEmail) ? '' : normalizeEmail(currentEmail))

  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { role },
    ban_duration: isActive ? 'none' : '876000h',
    ...(newPassword ? { password: newPassword } : {}),
    ...(emailChanged ? { email: nextEmail, email_confirm: true } : {}),
  })
  if (authError) {
    console.error('[users] auth update failed', authError.code, authError.status)
    if (authError.code === 'email_exists' || authError.code === 'user_already_exists') {
      return { error: '呢個電郵已經有帳號。' }
    }
    if (authError.code === 'validation_failed' || authError.code === 'email_address_invalid') {
      return { error: '電郵格式唔啱，請檢查有冇全形字、空格或者中文字。' }
    }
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

  try {
    if (clearSmtp) {
      await clearUserMailSmtp(admin, userId)
    } else if (smtpAppPassword) {
      let smtpEmail = smtpEmailInput
      if (!smtpEmail) {
        const { data: existingSmtp } = await admin
          .from('profile_mail_secrets')
          .select('smtp_email')
          .eq('user_id', userId)
          .maybeSingle<{ smtp_email: string | null }>()
        smtpEmail = normalizeEmail(existingSmtp?.smtp_email ?? '')
      }
      if (!smtpEmail) {
        return { error: '要設定寄件 App Password，請先填「寄件電郵」（Google／Gmail 帳號）。' }
      }
      await upsertUserMailSmtp(
        admin,
        userId,
        { smtpEmail, appPassword: smtpAppPassword },
        session.user.id,
      )
    } else if (smtpEmailInput) {
      await updateUserMailSmtpEmail(admin, userId, smtpEmailInput, session.user.id)
    }
  } catch (err) {
    console.error('[users] smtp update failed', err)
    return { error: err instanceof Error ? err.message : '寄件 App Password 儲存失敗。' }
  }

  revalidatePath('/settings/users')
  return { ok: '已儲存' }
}
