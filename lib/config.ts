import 'server-only'
import { createClient } from '@/lib/supabase/server'

/** Resolve config JSON via RPC (customer → venue → global). */
export async function resolveConfig(key: string, yard?: string | null, customerId?: string | null) {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('resolve_config', {
    p_key: key,
    p_yard: yard ?? null,
    p_customer_id: customerId ?? null,
  })
  if (error) {
    console.error('[config] resolve failed', key, yard, error.message)
    return null
  }
  return data as unknown
}

export async function resolveConfigNumber(key: string, yard?: string | null, fallback: number | null = null) {
  const value = await resolveConfig(key, yard)
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return fallback
}

export async function resolveConfigString(key: string, yard?: string | null, fallback = '') {
  const value = await resolveConfig(key, yard)
  if (typeof value === 'string') return value
  if (value == null) return fallback
  return String(value)
}
