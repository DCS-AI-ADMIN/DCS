import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { OperatorOption } from '@/lib/fridge-types'

export async function getOperators(): Promise<OperatorOption[]> {
  const supabase = await createClient()
  const { data } = await supabase
    .from('operators')
    .select('id, name')
    .order('sort_order')
    .order('name')
    .returns<OperatorOption[]>()
  return data ?? []
}
