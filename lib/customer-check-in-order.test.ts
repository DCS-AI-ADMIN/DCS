import assert from 'node:assert/strict'
import test from 'node:test'
import { compareCheckInCustomers } from './fridge-types.ts'

test('check-in customer list puts VIP first by vip_order, then non-VIP', () => {
  const customers = [
    { name: 'Walk-in', is_vip: false, vip_order: null },
    { name: 'Beta', is_vip: false, vip_order: null },
    { name: 'VIP 3', is_vip: true, vip_order: 3 },
    { name: 'VIP 1', is_vip: true, vip_order: 1 },
    { name: 'VIP 2', is_vip: true, vip_order: 2 },
    { name: 'Alpha', is_vip: false, vip_order: null },
  ]

  assert.deepEqual(
    [...customers].sort(compareCheckInCustomers).map((c) => c.name),
    ['VIP 1', 'VIP 2', 'VIP 3', 'Alpha', 'Beta', 'Walk-in'],
  )
})
