import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addDays,
  autoCloseWasCancelled,
  hkClock,
  isAutoCloseCountdownWindow,
  secondsUntilHkMidnight,
} from './dates.ts'

test('countdown window is 23:51-23:59 Hong Kong time', () => {
  const before = new Date('2026-12-27T15:50:00.000Z') // 23:50 HKT
  const start = new Date('2026-12-27T15:51:00.000Z') // 23:51 HKT
  const last = new Date('2026-12-27T15:59:30.000Z') // 23:59 HKT
  const midnight = new Date('2026-12-27T16:00:00.000Z') // 00:00 HKT next day
  assert.equal(isAutoCloseCountdownWindow(before), false)
  assert.equal(isAutoCloseCountdownWindow(start), true)
  assert.equal(isAutoCloseCountdownWindow(last), true)
  assert.equal(isAutoCloseCountdownWindow(midnight), false)
  assert.equal(hkClock(start).date, '2026-12-27')
  assert.equal(hkClock(midnight).date, '2026-12-28')
})

test('seconds until midnight counts down inside the warning window', () => {
  const at = new Date('2026-12-27T15:51:00.000Z')
  assert.equal(secondsUntilHkMidnight(at), 9 * 60)
})

test('cancel only blocks the midnight immediately after that night', () => {
  assert.equal(autoCloseWasCancelled('2026-12-27', '2026-12-28'), true)
  assert.equal(autoCloseWasCancelled('2026-12-27', '2026-12-29'), false)
  assert.equal(autoCloseWasCancelled(null, '2026-12-28'), false)
  assert.equal(addDays('2026-12-28', -1), '2026-12-27')
})
