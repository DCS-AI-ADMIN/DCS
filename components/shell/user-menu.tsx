'use client'

import Link from 'next/link'
import { LayoutGrid, LogOut, Users } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { signOut } from '@/lib/auth-actions'

const ROLE_LABELS = { admin: '管理員', staff: '員工', readonly: '只讀' } as const
const SIGN_OUT_FORM_ID = 'sign-out-form'

export function UserMenu({
  user,
}: {
  user: { displayName: string; username: string | null; role: keyof typeof ROLE_LABELS }
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
        aria-label="帳號選單"
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
          {user.displayName.slice(0, 1)}
        </span>
        <span className="hidden flex-col items-start leading-tight sm:flex">
          <span className="font-medium">{user.displayName}</span>
          <span className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-foreground">{user.displayName}</span>
            {user.username ? (
              <span className="truncate text-xs font-normal text-muted-foreground">{user.username}</span>
            ) : null}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link href="/overview" />}>
            <LayoutGrid aria-hidden="true" />
            總覽
          </DropdownMenuItem>
          {user.role === 'admin' && (
            <DropdownMenuItem render={<Link href="/settings/users" />}>
              <Users aria-hidden="true" />
              用戶管理
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          nativeButton
          render={<button type="submit" form={SIGN_OUT_FORM_ID} className="w-full" />}
        >
          <LogOut aria-hidden="true" />
          登出
        </DropdownMenuItem>
      </DropdownMenuContent>
      <form id={SIGN_OUT_FORM_ID} action={signOut} hidden />
    </DropdownMenu>
  )
}
