'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { updateUser, type UserFormState } from '@/app/(app)/settings/users/actions'
import { UserFields, type YardOption } from '@/components/users/user-fields'

export type ManagedUser = {
  id: string
  username: string
  email: string
  role: 'admin' | 'staff' | 'readonly'
  displayName: string
  yardCodes: string[]
  defaultYard: string | null
  isActive: boolean
  lastSignInAt: string | null
  /** Has encrypted Gmail App Password for outbound PDF mail. */
  hasMailSmtp: boolean
  /** Google account used for SMTP (may differ from login email). */
  smtpEmail: string
}

const ROLE_LABELS = { admin: '管理員', staff: '員工', readonly: '只讀' } as const

export function UserRow({
  user,
  yards,
  isSelf,
}: {
  user: ManagedUser
  yards: YardOption[]
  isSelf: boolean
}) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<UserFormState, FormData>(updateUser, {})
  const handled = useRef<UserFormState | null>(null)

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(`${user.displayName}：${state.ok}`)
      setOpen(false)
    }
  }, [state, user.displayName])

  const yardsLabel = user.role === 'admin' ? '全部場' : user.yardCodes.join('、') || '未分配'

  return (
    <div className="flex flex-col rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2 font-medium">
            {user.displayName}
            {isSelf && <span className="text-xs font-normal text-muted-foreground">（你）</span>}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            <span className="font-mono">{user.username || '（未設用戶名稱）'}</span>
            {user.email && ` · ${user.email}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>{ROLE_LABELS[user.role]}</Badge>
          <Badge variant="outline" className="font-mono">
            {yardsLabel}
          </Badge>
          {user.hasMailSmtp && <Badge variant="outline">可寄件</Badge>}
          {!user.isActive && <Badge variant="destructive">已停用</Badge>}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-controls={`edit-${user.id}`}
          >
            {open ? '收起' : '編輯'}
          </Button>
        </div>
      </div>

      {open && (
        <form
          id={`edit-${user.id}`}
          action={action}
          className="flex flex-col gap-4 border-t p-4"
          noValidate
        >
          <input type="hidden" name="user_id" value={user.id} />
          <UserFields
            idPrefix={`u-${user.id}`}
            yards={yards}
            initial={{
              displayName: user.displayName,
              role: user.role,
              yardCodes: user.yardCodes,
              defaultYard: user.defaultYard,
            }}
          />
          <div className="flex flex-col gap-2">
            <Label htmlFor={`email-${user.id}`}>登入電郵（可選）</Label>
            <Input
              id={`email-${user.id}`}
              name="email"
              type="email"
              autoComplete="off"
              defaultValue={user.email}
              className="h-10"
            />
            <p className="text-xs text-muted-foreground">留空即唔綁定；登入仍用用戶名稱。可以係公司郵箱。</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`smtp-email-${user.id}`}>寄件電郵（Gmail／Google）</Label>
              <Input
                id={`smtp-email-${user.id}`}
                name="smtp_email"
                type="email"
                autoComplete="off"
                defaultValue={user.smtpEmail}
                placeholder="例如 dcs.k.lui@gmail.com"
                className="h-10"
              />
              <p className="text-xs text-muted-foreground">
                要填產生 App Password 嗰個 Google 帳號。公司郵箱（如 k@…）通常唔得，除非係 Google Workspace。
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`smtp-${user.id}`}>
                寄件 App Password
                {user.hasMailSmtp ? '（已設定；留空即唔改）' : ''}
              </Label>
              <Input
                id={`smtp-${user.id}`}
                name="smtp_app_password"
                type="password"
                autoComplete="new-password"
                className="h-10"
                placeholder={user.hasMailSmtp ? '••••••••••••••••' : 'abcd efgh ijkl mnop'}
              />
              <p className="text-xs text-muted-foreground">
                必須係完整 16 位「應用程式密碼」，唔好填登入密碼。埋數／寄件會用呢組寄雪櫃表、油表、客戶表。
              </p>
            </div>
          </div>
          {user.hasMailSmtp && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" name="clear_smtp_app_password" value="on" className="size-4" />
              清除已儲存嘅寄件設定
            </label>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`pw-${user.id}`}>重設登入密碼（留空即唔改）</Label>
              <Input
                id={`pw-${user.id}`}
                name="new_password"
                type="password"
                autoComplete="new-password"
                className="h-10"
              />
            </div>
            <div className="flex items-center gap-3 md:pt-7">
              <Switch
                id={`active-${user.id}`}
                name="is_active"
                defaultChecked={user.isActive}
                disabled={isSelf}
              />
              <Label htmlFor={`active-${user.id}`} className="font-normal">
                帳號啟用
              </Label>
              {isSelf && <input type="hidden" name="is_active" value="on" />}
            </div>
          </div>
          {state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? '儲存中…' : '儲存'}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              取消
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
