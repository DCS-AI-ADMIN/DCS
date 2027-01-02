export type DispatchKind =
  | 'internal_bundle' // legacy
  | 'internal_fridge'
  | 'fuel'
  | 'customer_sheet'
  | 'customer_transfer'
  | 'customer_sheet_interim'

export const DISPATCH_KIND_LABEL: Record<DispatchKind, string> = {
  internal_bundle: '雪櫃表＋油表',
  internal_fridge: '雪櫃表',
  fuel: '油表',
  customer_sheet: '客戶雪櫃表',
  customer_transfer: '過貨資料',
  customer_sheet_interim: '中途客戶雪櫃表',
}

/** Picker id for one half of a legacy internal_bundle row. */
export function bundlePartPickerId(dispatchId: string, part: 'internal_fridge' | 'fuel') {
  return `${dispatchId}::${part}`
}

export function parseDispatchPickerId(raw: string): {
  dispatchId: string
  part: 'internal_fridge' | 'fuel' | null
} {
  const id = String(raw ?? '')
  if (id.endsWith('::internal_fridge')) {
    return { dispatchId: id.slice(0, -'::internal_fridge'.length), part: 'internal_fridge' }
  }
  if (id.endsWith('::fuel')) {
    return { dispatchId: id.slice(0, -'::fuel'.length), part: 'fuel' }
  }
  return { dispatchId: id, part: null }
}

/** Client-side safety net: never render a combined fridge+fuel checkbox. */
export function expandClosingPickerItems<
  T extends {
    id: string
    kind: DispatchKind
    recipient: string
    pdfCount: number
    label: string
    customerId: string | null
  },
>(items: T[]): T[] {
  return items.flatMap((item) => {
    const alreadySplit = item.id.includes('::internal_fridge') || item.id.includes('::fuel')
    if (alreadySplit) return [item]
    const isBundle =
      item.kind === 'internal_bundle' ||
      item.label.includes('雪櫃表＋油表') ||
      item.label.includes('雪櫃表+油表')
    if (!isBundle) return [item]
    if (item.pdfCount <= 1 && item.kind !== 'internal_bundle') return [item]
    return [
      {
        ...item,
        id: bundlePartPickerId(item.id, 'internal_fridge'),
        kind: 'internal_fridge' as DispatchKind,
        label: DISPATCH_KIND_LABEL.internal_fridge,
        pdfCount: 1,
        customerId: null,
      },
      {
        ...item,
        id: bundlePartPickerId(item.id, 'fuel'),
        kind: 'fuel' as DispatchKind,
        label: DISPATCH_KIND_LABEL.fuel,
        pdfCount: 1,
        customerId: null,
      },
    ]
  })
}
