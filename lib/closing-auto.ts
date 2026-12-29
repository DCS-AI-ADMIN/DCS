import 'server-only'
import { autoCloseWasCancelled, hkToday } from '@/lib/dates'
import { buildEmailDispatchQueue } from '@/lib/mail/dispatch'
import { isMailConfigured, sendDayEmailDispatches } from '@/lib/mail/send'
import { fillEstimatedReadingsForDay } from '@/lib/fridge-fill-estimated'
import { persistClosingPdfs } from '@/lib/pdf/persist'
import { createAdminClient } from '@/lib/supabase/admin'

export type AutoCloseTarget = {
  yard: string
  yardName: string
  date: string
  cancelledOn: string | null
}

export async function listOpenSheetsForAutoClose(yardCodes?: string[]) {
  const admin = createAdminClient()
  let query = admin
    .from('daily_sheets')
    .select('yard_code, business_date, status, auto_close_cancelled_on, yards(name)')
    .eq('status', 'open')
    .order('business_date')
  if (yardCodes?.length) query = query.in('yard_code', yardCodes)
  const { data, error } = await query.returns<
    {
      yard_code: string
      business_date: string
      status: 'open' | 'closed'
      auto_close_cancelled_on: string | null
      yards: { name: string } | { name: string }[] | null
    }[]
  >()
  if (error) {
    console.error('[closing.auto] list open failed', error.message)
    if (/auto_close_cancelled_on/i.test(error.message)) {
      let fallback = admin
        .from('daily_sheets')
        .select('yard_code, business_date, status, yards(name)')
        .eq('status', 'open')
        .order('business_date')
      if (yardCodes?.length) fallback = fallback.in('yard_code', yardCodes)
      const retry = await fallback.returns<
        {
          yard_code: string
          business_date: string
          status: 'open' | 'closed'
          yards: { name: string } | { name: string }[] | null
        }[]
      >()
      if (retry.error) {
        console.error('[closing.auto] list open fallback failed', retry.error.message)
        return [] as AutoCloseTarget[]
      }
      return (retry.data ?? []).map((row) => {
        const yard = Array.isArray(row.yards) ? row.yards[0] : row.yards
        return {
          yard: row.yard_code,
          yardName: yard?.name ?? row.yard_code,
          date: row.business_date,
          cancelledOn: null,
        }
      })
    }
    return [] as AutoCloseTarget[]
  }
  return (data ?? []).map((row) => {
    const yard = Array.isArray(row.yards) ? row.yards[0] : row.yards
    return {
      yard: row.yard_code,
      yardName: yard?.name ?? row.yard_code,
      date: row.business_date,
      cancelledOn: row.auto_close_cancelled_on,
    }
  })
}

export async function listPendingAutoCloseMail(yardCodes?: string[]) {
  const admin = createAdminClient()
  let query = admin
    .from('daily_sheets')
    .select('yard_code, business_date')
    .eq('auto_close_mail_pending', true)
    .eq('status', 'closed')
    .order('business_date')
  if (yardCodes?.length) query = query.in('yard_code', yardCodes)
  const { data, error } = await query.returns<{ yard_code: string; business_date: string }[]>()
  if (error) {
    console.error('[closing.auto] pending mail list failed', error.message)
    return [] as { yard: string; date: string }[]
  }
  return (data ?? []).map((row) => ({ yard: row.yard_code, date: row.business_date }))
}

async function finishAutoCloseMail(yard: string, date: string, actingUserId: string | null) {
  const persist = await persistClosingPdfs(yard, date, actingUserId)
  if (persist.errors.length) {
    console.error('[closing.auto] pdf persist', yard, date, persist.errors)
  }

  if (!(await isMailConfigured(actingUserId))) {
    console.error('[closing.auto] mail not configured', yard, date)
    return { sent: 0, failed: 0, mailNote: '未設定寄件，自動埋數後未有寄出電郵。' }
  }

  try {
    await buildEmailDispatchQueue(yard, date, { resetSent: true })
    const result = await sendDayEmailDispatches(yard, date, actingUserId)
    const admin = createAdminClient()
    await admin.rpc('mark_auto_close_mail_done', { p_yard: yard, p_date: date })
    if (!result.configured) return { sent: 0, failed: 0, mailNote: '未設定寄件。' }
    return {
      sent: result.sent,
      failed: result.failed,
      mailNote:
        result.failed > 0
          ? `已寄 ${result.sent} 封，失敗 ${result.failed} 封。`
          : result.sent > 0
            ? `已寄出 ${result.sent} 封。`
            : '冇需要寄出嘅電郵。',
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '寄信失敗'
    console.error('[closing.auto] mail failed', yard, date, message)
    return { sent: 0, failed: 1, mailNote: message }
  }
}

export async function runAutoCloseForYardDate(
  yard: string,
  date: string,
  actingUserId: string | null,
) {
  const admin = createAdminClient()
  await admin.rpc('sync_auto_fuel_variance', { p_yard: yard, p_date: date })
  try {
    const fill = await fillEstimatedReadingsForDay(yard, date)
    if (fill.filled > 0) {
      console.info('[closing.auto] filled estimated readings before close', yard, date, fill)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[closing.auto] fill estimated failed', yard, date, message)
    throw new Error('自動數據失敗，未有埋數。')
  }
  const { data, error } = await admin.rpc('auto_finalize_closing', { p_yard: yard, p_date: date })
  if (error) {
    if (/已取消自動埋數/.test(error.message)) return { skipped: true as const, reason: error.message }
    throw new Error(error.message)
  }
  const mail = await finishAutoCloseMail(yard, date, actingUserId)
  return { skipped: false as const, next: String(data), ...mail }
}

export async function runDueAutoCloses(actingUserId: string | null, yardCodes?: string[]) {
  const today = hkToday()
  const open = await listOpenSheetsForAutoClose(yardCodes)
  const due = open
    .filter((row) => row.date < today && !autoCloseWasCancelled(row.cancelledOn, today))
    .sort((a, b) => a.yard.localeCompare(b.yard) || a.date.localeCompare(b.date))

  const closed: { yard: string; date: string; mailNote: string }[] = []
  for (const row of due) {
    try {
      const result = await runAutoCloseForYardDate(row.yard, row.date, actingUserId)
      if (!result.skipped) closed.push({ yard: row.yard, date: row.date, mailNote: result.mailNote })
    } catch (err) {
      console.error('[closing.auto] close failed', row.yard, row.date, err)
    }
  }

  const pending = await listPendingAutoCloseMail(yardCodes)
  for (const row of pending) {
    if (closed.some((c) => c.yard === row.yard && c.date === row.date)) continue
    try {
      const mail = await finishAutoCloseMail(row.yard, row.date, actingUserId)
      closed.push({ yard: row.yard, date: row.date, mailNote: mail.mailNote })
    } catch (err) {
      console.error('[closing.auto] pending mail failed', row.yard, row.date, err)
    }
  }

  return closed
}
