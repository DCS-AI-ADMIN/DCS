/** List-tab URL that opens the entry popup on a bay, or on one row of that bay. */
export function routeEntryHref(yard: string, date: string, bay?: string | null, row?: number | null) {
  const params = new URLSearchParams({ date, tab: 'list' })
  if (bay) params.set('entryBay', bay)
  if (bay && row) params.set('entryRow', String(row))
  return `/${yard}/routes?${params}`
}
