import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { slotKey } from '@/lib/dates'

export type YardHeader = {
  code: string
  name: string
  address: string | null
  tel: string | null
  fax: string | null
  email: string | null
}

export type CustomerHeader = {
  id: string
  name: string
  short_code: string | null
  doc_title: string | null
  tel: string | null
  fax: string | null
  print_customer_sheet: boolean
  po_required: boolean
}

export type CustomerReading = { display?: string; source?: string; is_fallback?: boolean }

export type CustomerSheetRow = {
  container_no: string
  readings: Record<string, CustomerReading | string>
  custom_fields?: Record<string, unknown> | null
  po?: string | null
}

function poFromFields(fields: Record<string, unknown> | null | undefined) {
  if (!fields) return null
  const raw = fields.po ?? fields.PO ?? fields.purchase_order
  if (raw === undefined || raw === null) return null
  const text = String(raw).trim()
  return text || null
}

export async function loadYardHeader(yard: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('yards')
    .select('code, name, address, tel, fax, email')
    .eq('code', yard)
    .maybeSingle<YardHeader>()
  return data
}

export async function loadCustomerSheetIndex(yard: string, date: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('customer_fridge_logs')
    .select(
      'customer_id, customers!inner(id, name, short_code, doc_title, tel, fax, print_customer_sheet, po_required)',
    )
    .eq('yard_code', yard)
    .eq('business_date', date)
    .returns<{ customer_id: string; customers: CustomerHeader }[]>()

  const byCustomer = new Map<string, CustomerHeader & { count: number }>()
  for (const row of data ?? []) {
    const existing = byCustomer.get(row.customer_id)
    if (existing) existing.count += 1
    else byCustomer.set(row.customer_id, { ...row.customers, count: 1 })
  }
  return [...byCustomer.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'))
}

export async function loadCustomerSheet(yard: string, date: string, customerId: string) {
  const supabase = await createClient()
  const [{ data: customer }, { data: rows }, { data: slots }] = await Promise.all([
    supabase
      .from('customers')
      .select('id, name, short_code, doc_title, tel, fax, print_customer_sheet, po_required')
      .eq('id', customerId)
      .maybeSingle<CustomerHeader>(),
    supabase
      .from('customer_fridge_logs')
      .select('container_no, readings, custom_fields')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .eq('customer_id', customerId)
      .order('container_no')
      .returns<CustomerSheetRow[]>(),
    supabase
      .from('daily_sheet_slots')
      .select('slot_time, label')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order')
      .returns<{ slot_time: string; label: string }[]>(),
  ])

  const rowList = (rows ?? []).map((r) => ({
    ...r,
    po: poFromFields(r.custom_fields),
  }))
  const slotList = (slots ?? []).map((s) => ({ key: slotKey(s.slot_time), label: s.label || slotKey(s.slot_time) }))
  const known = new Set(slotList.map((s) => s.key))
  const extra = new Set<string>()
  for (const r of rowList) {
    for (const k of Object.keys(r.readings ?? {})) if (k !== '_last' && !known.has(k)) extra.add(k)
  }
  const columns = [...slotList, ...[...extra].sort().map((k) => ({ key: k, label: k }))].sort((a, b) =>
    a.key.localeCompare(b.key),
  )

  return { customer, rows: rowList, columns }
}

export function customerReadingText(value: CustomerReading | string | undefined) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  return value.display ?? ''
}

export function pdfFileName(parts: (string | null | undefined)[]) {
  return parts
    .filter(Boolean)
    .join('_')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
}
