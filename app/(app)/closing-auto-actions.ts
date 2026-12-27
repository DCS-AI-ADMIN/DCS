'use server'

import { revalidatePath } from 'next/cache'
import { canWrite, getAccessibleYards, requireUser } from '@/lib/auth'
import { runDueAutoCloses, listOpenSheetsForAutoClose, listPendingAutoCloseMail } from '@/lib/closing-auto'
import { autoCloseWasCancelled, hkToday, isAutoCloseCountdownWindow } from '@/lib/dates'
import { createClient } from '@/lib/supabase/server'
import type { ActionResult } from '@/lib/fridge-types'

export type AutoCloseStatus = {
  countdown: { yard: string; yardName: string; date: string }[]
  overdue: { yard: string; yardName: string; date: string }[]
  pendingMail: number
  canCancel: boolean
}

export async function getAutoCloseStatus(): Promise<AutoCloseStatus> {
  const session = await requireUser()
  const yards = await getAccessibleYards()
  const codes = yards.map((y) => y.code)
  const today = hkToday()
  const open = await listOpenSheetsForAutoClose(codes)
  const pending = await listPendingAutoCloseMail(codes)
  const countdown = isAutoCloseCountdownWindow()
    ? open
        .filter((row) => row.date <= today && !autoCloseWasCancelled(row.cancelledOn, today) && row.cancelledOn !== today)
        .map(({ yard, yardName, date }) => ({ yard, yardName, date }))
    : []
  const overdue = open
    .filter((row) => row.date < today && !autoCloseWasCancelled(row.cancelledOn, today))
    .map(({ yard, yardName, date }) => ({ yard, yardName, date }))

  return {
    countdown,
    overdue,
    pendingMail: pending.length,
    canCancel: canWrite(session.role),
  }
}

export async function cancelAutoClose(yard: string, date: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '你冇權限取消自動埋數。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('cancel_auto_close', { p_yard: yard, p_date: date })
  if (error) return { error: error.message }
  revalidatePath('/', 'layout')
  return { ok: '已取消今晚自動埋數' }
}

export async function runAutoCloseNow(): Promise<ActionResult & { closed?: number }> {
  const session = await requireUser()
  const yards = await getAccessibleYards()
  const closed = await runDueAutoCloses(
    session.user.id,
    yards.map((y) => y.code),
  )
  if (closed.length) revalidatePath('/', 'layout')
  return { ok: closed.length ? `已自動埋數 ${closed.length} 日` : '冇需要自動埋數', closed: closed.length }
}
