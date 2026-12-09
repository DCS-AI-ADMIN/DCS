import assert from 'node:assert/strict'
import test from 'node:test'
import { estimatesForMissingSlot } from './fridge-estimate.ts'
import type { FridgeRow, SheetSlot } from './fridge-types.ts'

const slot: SheetSlot = { slot_time: '10:00:00', label: '10:00', forced_label: null }

function row(overrides: Partial<FridgeRow> = {}): FridgeRow {
  return {
    id: '1',
    container_no: 'MSKU1234567',
    customer_id: 'c',
    customer_name: 'A',
    set_point: -18,
    entry_date: '2026-12-01',
    declared_entry_date: null,
    entry_at: '2026-12-01T09:00:00+08:00',
    entry_label: null,
    exit_date: null,
    exit_at: null,
    exit_label: null,
    freeze_start_label: null,
    freeze_stop_at: null,
    freeze_window_start: null,
    freeze_window_end: null,
    instant_freeze_stop: false,
    source: 'check_in',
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
    ...overrides,
  }
}

test('estimatesForMissingSlot fills only the unread editable cell', () => {
  const { items, skippedNoSetPoint } = estimatesForMissingSlot([row()], slot, '2026-12-01', () => 0)
  assert.equal(skippedNoSetPoint, 0)
  assert.deepEqual(items, [{ logId: '1', slot: '10:00:00', value: -18.5 }])
})

test('estimatesForMissingSlot leaves pre-entry, exited, recorded, and no-set-point cells blank', () => {
  const beforeEntry = row({ id: 'nil', entry_at: '2026-12-01T11:00:00+08:00' })
  const exited = row({
    id: 'out',
    exit_date: '2026-12-01',
    exit_at: '2026-12-01T09:30:00+08:00',
  })
  const recorded = row({
    id: 'done',
    readings: { '10:00': { value: -17.2, status: 'normal' } },
  })
  const confirmed = row({
    id: 'word',
    readings: { '10:00': { value: null, status: 'normal', confirmed: true } },
  })
  const noSetPoint = row({ id: 'empty-sp', set_point: null })

  const { items, skippedNoSetPoint } = estimatesForMissingSlot(
    [beforeEntry, exited, recorded, confirmed, noSetPoint],
    slot,
    '2026-12-01',
    () => 0,
  )
  assert.deepEqual(items, [])
  assert.equal(skippedNoSetPoint, 1)
})

test('estimatesForMissingSlot skips broken cabinets so the temperature stays manual', () => {
  const broken = row({ id: 'bad', broken: true })
  const { items, skippedNoSetPoint, skippedBroken } = estimatesForMissingSlot([broken, row()], slot, '2026-12-01', () => 0)
  assert.equal(skippedNoSetPoint, 0)
  assert.equal(skippedBroken, 1)
  assert.deepEqual(items, [{ logId: '1', slot: '10:00:00', value: -18.5 }])
})
