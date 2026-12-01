/** Keys stored in `yards.modules` (see migration 002). */
export type YardModule = 'fridge' | 'transfer' | 'fuel' | 'route_map'

/** Nav segment → module key. `null` = always available (e.g. documents). */
export const NAV_MODULE: Record<string, YardModule | null> = {
  fridge: 'fridge',
  routes: 'route_map',
  transfers: 'transfer',
  fuel: 'fuel',
  documents: null,
}

export function yardHasModule(yard: { modules?: string[] | null }, module: YardModule) {
  // Empty array = treat as fully enabled (legacy / unset).
  if (!yard.modules?.length) return true
  return yard.modules.includes(module)
}
