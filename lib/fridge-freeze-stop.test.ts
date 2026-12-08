import assert from 'node:assert/strict'
import test from 'node:test'
import { cappedFreezeStop, defaultCheckoutFreezeStop } from './fridge-freeze-stop.ts'

test('capped freeze stop never passes the entry clock', () => {
  assert.equal(cappedFreezeStop('2026-06-01', '11:00', '2026-06-05', '15:00'), '11:00')
  assert.equal(cappedFreezeStop('2026-06-01', '11:00', '2026-06-05', '09:00'), '09:00')
  assert.equal(cappedFreezeStop('2026-06-01', '11:00', '2026-06-01', '15:00'), '11:00')
})

test('instant freeze stop follows the real exit time even when overtime', () => {
  const later = {
    instant: true,
    entryDate: '2026-06-01',
    entryTime: '11:00',
    sheetDate: '2026-06-05',
    exitTime: '15:00',
  }
  const sameDay = { ...later, sheetDate: '2026-06-01', exitTime: '15:30' }
  const earlier = { ...later, exitTime: '09:00' }

  assert.equal(defaultCheckoutFreezeStop(later), '15:00')
  assert.equal(defaultCheckoutFreezeStop(sameDay), '15:30')
  assert.equal(defaultCheckoutFreezeStop(earlier), '09:00')
  assert.equal(defaultCheckoutFreezeStop({ ...later, instant: false }), '11:00')
  assert.equal(defaultCheckoutFreezeStop({ ...sameDay, instant: false }), '11:00')
})