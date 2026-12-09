'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import {
  PDF_EXPORT_PATH_KINDS,
  PDF_EXPORT_PATH_LABELS,
  pdfExportPathKey,
  type PdfExportPathKind,
} from '@/lib/pdf-export-paths'
import { parseEmailList } from '@/lib/emails'
import { createClient } from '@/lib/supabase/server'
import type { YardModule } from '@/lib/yard-modules'

export type YardSettingsState = { error?: string; ok?: string; savedAt?: number }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CODE_RE = /^[A-Z]{1,3}$/
const MODULES: YardModule[] = ['fridge', 'transfer', 'fuel', 'route_map']
const PATH_MAX = 500

function text(formData: FormData, key: string, max = 200) {
  const v = String(formData.get(key) ?? '').trim()
  return v ? v.slice(0, max) : null
}

async function upsertVenueConfig(
  supabase: Awaited<ReturnType<typeof createClient>>,
  yard: string,
  key: string,
  value: string,
) {
  const { data: existing } = await supabase
    .from('config_entries')
    .select('id')
    .eq('scope', 'venue')
    .eq('scope_ref', yard)
    .eq('key', key)
    .maybeSingle<{ id: string }>()

  if (existing) {
    return supabase.from('config_entries').update({ value }).eq('id', existing.id)
  }
  return supabase.from('config_entries').insert({
    scope: 'venue',
    scope_ref: yard,
    key,
    value,
  })
}

export async function saveYard(_prev: YardSettingsState, formData: FormData): Promise<YardSettingsState> {
  await requireRole('admin')

  const code = (text(formData, 'code', 3) ?? '').toUpperCase()
  const name = text(formData, 'name', 60)
  const address = text(formData, 'address', 200)
  const emails = parseEmailList(text(formData, 'email', 1000))
  const contactEmails = parseEmailList(text(formData, 'contact_email', 200))
  const tel = text(formData, 'tel', 80)
  const fax = text(formData, 'fax', 80)

  if (!CODE_RE.test(code)) return { error: '場地代碼唔啱。' }
  if (!name) return { error: '請輸入場地名稱。' }
  if (!address) return { error: '請輸入地址。' }
  if (contactEmails.length === 0) return { error: '請輸入場地電郵。' }
  if (contactEmails.length > 1) return { error: '場地電郵只可以填一個。' }
  if (!EMAIL_RE.test(contactEmails[0])) return { error: `場地電郵格式唔啱：${contactEmails[0]}` }
  if (emails.length === 0) return { error: '請輸入內部寄件電郵。' }
  const badEmail = emails.find((email) => !EMAIL_RE.test(email))
  if (badEmail) return { error: `內部寄件電郵格式唔啱：${badEmail}` }
  const email = emails.join(', ')

  const modules = MODULES.filter((m) => formData.get(`module_${m}`) === 'on')
  if (modules.length === 0) return { error: '至少要開一個模組。' }

  const supabase = await createClient()
  const { data: current, error: readError } = await supabase
    .from('yards')
    .select('custom_fields')
    .eq('code', code)
    .maybeSingle<{ custom_fields: Record<string, unknown> | null }>()
  if (readError) {
    console.error('[yards] read failed', code, readError.message)
    return { error: '儲存失敗，請再試。' }
  }
  const customFields = {
    ...(current?.custom_fields ?? {}),
    contact_email: contactEmails[0],
  }
  const { error } = await supabase
    .from('yards')
    .update({
      name,
      address,
      email,
      tel,
      fax,
      modules,
      custom_fields: customFields,
    })
    .eq('code', code)

  if (error) {
    console.error('[yards] save failed', code, error.message)
    return { error: '儲存失敗，請再試。' }
  }

  revalidatePath('/settings/yards')
  revalidatePath('/', 'layout')
  return { ok: `已儲存 ${name}`, savedAt: Date.now() }
}

export async function saveYardPdfPaths(
  _prev: YardSettingsState,
  formData: FormData,
): Promise<YardSettingsState> {
  await requireRole('admin')

  const code = (text(formData, 'code', 3) ?? '').toUpperCase()
  if (!CODE_RE.test(code)) return { error: '場地代碼唔啱。' }

  const paths = {} as Record<PdfExportPathKind, string>
  for (const kind of PDF_EXPORT_PATH_KINDS) {
    const raw = String(formData.get(`path_${kind}`) ?? '').trim()
    if (raw.length > PATH_MAX) {
      return { error: `${PDF_EXPORT_PATH_LABELS[kind]} 路徑太長。` }
    }
    paths[kind] = raw
  }

  const supabase = await createClient()
  const { data: yard } = await supabase
    .from('yards')
    .select('code, name')
    .eq('code', code)
    .maybeSingle<{ code: string; name: string }>()
  if (!yard) return { error: '搵唔到呢個場。' }

  for (const kind of PDF_EXPORT_PATH_KINDS) {
    const { error } = await upsertVenueConfig(supabase, code, pdfExportPathKey(kind), paths[kind])
    if (error) {
      console.error('[yards] pdf path save failed', code, kind, error.message)
      return { error: '儲存 PDF 路徑失敗，請再試。' }
    }
  }

  revalidatePath('/settings/yards')
  revalidatePath(`/${code}/documents`)
  return { ok: `已儲存 ${yard.name} PDF 路徑`, savedAt: Date.now() }
}
