import assert from 'node:assert/strict'
import test from 'node:test'
import { overlayCustomerFreezeStopReadings } from './customer-sheet-stop.ts'

const slots = ['07:30', '10:30', '13:30', '16:30', '19:30', '21:30']

test('20:45 stop moves from 19:30 to 21:30 and restores 19:30 temperature', () => {
  const next = overlayCustomerFreezeStopReadings(
    {
      '19:30': { display: '20:45停', source: 'label' },
      '21:30': { display: 'OUT', source: 'label' },
    },
    {
      slotKeys: slots,
      stopTime: '20:45',
      setPoint: -18,
      slotReadings: { '19:30': { status: 'normal', value: -17.5 } },
    },
  )
  assert.equal((next['19:30'] as { display: string }).display, '-17.5')
  assert.equal((next['21:30'] as { display: string }).display, '20:45停')
})

test('stop after the last slot hides the stop label', () => {
  const next = overlayCustomerFreezeStopReadings(
    {
      '21:30': { display: '22:45停', source: 'label' },
    },
    {
      slotKeys: slots,
      stopTime: '22:45',
      setPoint: -20,
      slotReadings: { '21:30': { status: 'normal', value: -19.2 } },
    },
  )
  assert.equal((next['21:30'] as { display: string }).display, '-19.2')
})

test('restored slot keeps alarm or trip status', () => {
  const next = overlayCustomerFreezeStopReadings(
    { '19:30': { display: '20:45停', source: 'label' } },
    {
      slotKeys: slots,
      stopTime: '20:45',
      slotReadings: { '19:30': { status: 'tripped', value: null } },
    },
  )
  assert.equal((next['19:30'] as { display: string }).display, '跳掣')
  assert.equal((next['21:30'] as { display: string }).display, '20:45停')
})
