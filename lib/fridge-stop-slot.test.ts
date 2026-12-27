import assert from 'node:assert/strict'
import test from 'node:test'
import { freezeStopLabel, freezeStopLabelSlot, isFreezeStopLabel } from './fridge-stop-slot.ts'

const slots = ['07:30', '10:30', '13:30', '16:30', '19:30', '21:30']

test('20:45 stop is written in the next slot after 19:30', () => {
  assert.equal(freezeStopLabelSlot(slots, '20:45'), '21:30')
  assert.equal(freezeStopLabel('20:45'), '20:45停')
})

test('stop at or after the last slot is not shown', () => {
  assert.equal(freezeStopLabelSlot(slots, '21:30'), null)
  assert.equal(freezeStopLabelSlot(slots, '22:30'), null)
  assert.equal(freezeStopLabelSlot(slots, '22:45'), null)
})

test('stop before the first slot uses the first slot', () => {
  assert.equal(freezeStopLabelSlot(slots, '07:00'), '07:30')
})

test('isFreezeStopLabel matches sheet stop text', () => {
  assert.equal(isFreezeStopLabel('20:45停'), true)
  assert.equal(isFreezeStopLabel('8:05停'), true)
  assert.equal(isFreezeStopLabel('OUT'), false)
})
