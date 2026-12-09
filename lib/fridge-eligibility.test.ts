import assert from 'node:assert/strict'
import test from 'node:test'
import { isReadingRecorded, inFreezeWindow, slotCellKind, isSlotMissing } from './fridge-eligibility.ts'
import type { FridgeRow, SheetSlot } from './fridge-types.ts'

test('isReadingRecorded treats confirmed normal as done', () => {
  assert.equal(isReadingRecorded({ value: null, status: 'normal', confirmed: true }), true)
  assert.equal(isReadingRecorded({ value: null, status: 'normal' }), false)
  assert.equal(isReadingRecorded({ value: -18, status: 'normal' }), true)
  assert.equal(isReadingRecorded({ value: null, status: 'alarm' }), true)
  assert.equal(isReadingRecorded(undefined), false)
})

test('inFreezeWindow wraps overnight windows', () => {
  assert.equal(inFreezeWindow('10:00', '08:00', '18:00'), true)
  assert.equal(inFreezeWindow('07:00', '08:00', '18:00'), false)
  assert.equal(inFreezeWindow('23:00', '22:00', '06:00'), true)
  assert.equal(inFreezeWindow('03:00', '22:00', '06:00'), true)
  assert.equal(inFreezeWindow('12:00', '22:00', '06:00'), false)
  assert.equal(inFreezeWindow('12:00', null, null), true)
})

test('slotCellKind marks pre-entry as nil and post-exit as out', () => {
  const slot: SheetSlot = { slot_time: '10:00:00', label: '10:00', forced_label: null }
  const base = {
    id: '1',
    container_no: 'MSKU1234567',
    customer_id: 'c',
    customer_name: 'A',
    set_point: -18,
    entry_date: '2026-12-01',
    declared_entry_date: null,
    entry_at: '2026-12-01T11:00:00+08:00',
    entry_label: null,
    exit_date: null,
    exit_at: null,
    exit_label: null,
    freeze_start_label: null,
    freeze_stop_at: null,
    freeze_window_start: null,
    freeze_window_end: null,
    instant_freeze_stop: false,
    source: 'check_in' as const,
    isNewToday: true,
    readings: {},
    remark: '',
    long_run: false,
    broken: false,
    po: null,
    po_required: false,
    bk_at: null,
    bk_remind_at: null,
    bk_transfer: false,
  } satisfies FridgeRow

  assert.equal(slotCellKind(base, slot, '2026-12-01'), 'nil')
  assert.equal(isSlotMissing(base, slot, '2026-12-01'), false)

  const onSite = {
    ...base,
    entry_at: '2026-12-01T09:00:00+08:00',
  }
  assert.equal(slotCellKind(onSite, slot, '2026-12-01'), 'editable')
  assert.equal(isSlotMissing(onSite, slot, '2026-12-01'), true)

  const exited = {
    ...onSite,
    exit_date: '2026-12-01',
    exit_at: '2026-12-01T09:30:00+08:00',
  }
  assert.equal(slotCellKind(exited, slot, '2026-12-01'), 'out')
})

test('slotCellKind marks nil_on_transfer slots as nil for 過貨打凍 even after 08:00 entry', () => {
  const slot1030: SheetSlot = {
    slot_time: '10:30:00',
    label: '10:30',
    forced_label: null,
    nil_on_transfer: true,
  }
  const slot1330: SheetSlot = {
    slot_time: '13:30:00',
    label: '13:30',
    forced_label: null,
    nil_on_transfer: false,
  }
  const transfer = {
    id: '1',
    container_no: 'DCSU5111108',
    customer_id: 'c',
    customer_name: '亞洲',
    set_point: 3,
    entry_date: '2026-12-01',
    declared_entry_date: null,
    entry_at: '2026-12-01T08:00:00+08:00',
    entry_label: '過貨',
    exit_date: null,
    exit_at: null,
    exit_label: null,
    freeze_start_label: '過貨',
    freeze_stop_at: null,
    freeze_window_start: null,
    freeze_window_end: null,
    instant_freeze_stop: false,
    source: 'transfer_freeze' as const,
    isNewToday: true,
    readings: {},
    remark: '',
    long_run: false,
    broken: false,
    po: null,
    po_required: false,
    bk_at: null,
    bk_remind_at: null,
    bk_transfer: false,
  } satisfies FridgeRow

  assert.equal(slotCellKind(transfer, slot1030, '2026-12-01'), 'nil')
  assert.equal(slotCellKind(transfer, slot1330, '2026-12-01'), 'editable')
})
