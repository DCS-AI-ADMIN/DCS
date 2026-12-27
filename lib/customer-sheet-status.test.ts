import assert from 'node:assert/strict'
import test from 'node:test'
import {
  customerStatusDisplay,
  isCustomerStatusAlert,
  overlayCustomerStatusCell,
  overlayCustomerStatusReadings,
} from './customer-sheet-status.ts'

test('customerStatusDisplay matches the internal fridge sheet', () => {
  assert.equal(customerStatusDisplay('tripped', null), '跳掣')
  assert.equal(customerStatusDisplay('alarm', null), '警報')
  assert.equal(customerStatusDisplay('alarm', -12), '-12.0 警報')
  assert.equal(customerStatusDisplay('not_visible', null), '睇唔到')
})

test('overlay keeps labels and replaces auto-filled temperatures', () => {
  assert.deepEqual(
    overlayCustomerStatusCell({ display: 'NIL', source: 'label' }, { status: 'tripped', value: null }),
    { display: 'NIL', source: 'label' },
  )
  assert.deepEqual(
    overlayCustomerStatusCell({ display: '-18.0', source: 'set_point', is_fallback: true }, { status: 'tripped', value: null }),
    { display: '跳掣', source: 'status', is_fallback: false, status: 'tripped' },
  )
  assert.deepEqual(
    overlayCustomerStatusCell({ display: '-18.0', source: 'actual' }, { status: 'alarm', value: -9.5 }),
    { display: '-9.5 警報', source: 'status', is_fallback: false, status: 'alarm' },
  )
})

test('overlayCustomerStatusReadings only rewrites flagged slots', () => {
  const next = overlayCustomerStatusReadings(
    {
      '07:30': { display: '-18.0', source: 'set_point' },
      '10:30': { display: 'OUT', source: 'label' },
    },
    { '07:30': { status: 'tripped', value: null } },
  )
  assert.equal((next['07:30'] as { display: string }).display, '跳掣')
  assert.equal((next['10:30'] as { display: string }).display, 'OUT')
})

test('isCustomerStatusAlert marks alarm and trip cells', () => {
  assert.equal(isCustomerStatusAlert({ display: '跳掣', source: 'status', status: 'tripped' }), true)
  assert.equal(isCustomerStatusAlert({ display: '-18.0', source: 'actual' }), false)
})
