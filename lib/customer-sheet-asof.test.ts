import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyCustomerSheetAsOf,
  asOfFileExtra,
  asOfHint,
  blankInterimUncopiedCells,
  lastSlotUpToAsOf,
  missingReadingsUpToAsOf,
  parseAsOfTime,
  preserveCutoffFreezeStopLabel,
  slotsUpToAsOf,
} from './customer-sheet-asof.ts'

const weekday = [
  { key: '07:30', label: '7:30' },
  { key: '10:30', label: '10:30' },
  { key: '13:30', label: '13:30' },
  { key: '16:30', label: '16:30' },
  { key: '19:30', label: '19:30' },
  { key: '21:30', label: '21:30' },
]

const holiday = [
  { key: '08:30', label: '8:30' },
  { key: '10:30', label: '10:30' },
  { key: '13:30', label: '13:30' },
  { key: '16:30', label: '16:30' },
  { key: '20:30', label: '20:30' },
]

test('18:00 keeps weekday slots through 16:30', () => {
  assert.deepEqual(
    slotsUpToAsOf(weekday, '18:00').map((slot) => slot.key),
    ['07:30', '10:30', '13:30', '16:30'],
  )
})

test('16:00 keeps weekday slots through 13:30', () => {
  assert.deepEqual(
    slotsUpToAsOf(weekday, '16:00').map((slot) => slot.key),
    ['07:30', '10:30', '13:30'],
  )
})

test('holiday slots use the same cutoff', () => {
  assert.deepEqual(
    slotsUpToAsOf(holiday, '18:00').map((slot) => slot.key),
    ['08:30', '10:30', '13:30', '16:30'],
  )
})

test('parseAsOfTime accepts HH:MM and rejects junk', () => {
  assert.equal(parseAsOfTime('18:00'), '18:00')
  assert.equal(parseAsOfTime('18:00:00'), '18:00')
  assert.equal(parseAsOfTime('25:00'), null)
  assert.equal(parseAsOfTime('abc'), null)
})

test('hint and file extra use the as-of clock, not the last slot', () => {
  assert.equal(asOfHint('18:00'), '截至 18:00')
  assert.equal(asOfFileExtra('18:00'), '截至1800')
})

test('17:00 stop label moves onto 16:30 when 19:30 is cut off', () => {
  const next = preserveCutoffFreezeStopLabel(
    {
      '16:30': { display: '-18.0', source: 'actual' },
      '19:30': { display: '17:00停', source: 'label' },
    },
    {
      allSlotKeys: weekday.map((slot) => slot.key),
      keptSlotKeys: ['07:30', '10:30', '13:30', '16:30'],
      stopTime: '17:00',
      asOf: '18:00',
    },
  )
  assert.equal((next['16:30'] as { display: string }).display, '17:00停')
})

test('stop after as-of does not rewrite the last kept slot', () => {
  const next = preserveCutoffFreezeStopLabel(
    { '16:30': { display: '-18.0', source: 'actual' } },
    {
      allSlotKeys: weekday.map((slot) => slot.key),
      keptSlotKeys: ['07:30', '10:30', '13:30', '16:30'],
      stopTime: '18:30',
      asOf: '18:00',
    },
  )
  assert.equal((next['16:30'] as { display: string }).display, '-18.0')
})

test('applyCustomerSheetAsOf filters columns and restores a truncated stop label', () => {
  const sheet = applyCustomerSheetAsOf(
    weekday,
    [
      {
        container_no: 'TEST123',
        stopTime: '17:00',
        readings: {
          '16:30': { display: '-18.1', source: 'actual' },
          '19:30': { display: '17:00停', source: 'label' },
          '21:30': { display: 'OUT', source: 'label' },
        },
      },
    ],
    '18:00',
  )
  assert.deepEqual(
    sheet.columns.map((column) => column.key),
    ['07:30', '10:30', '13:30', '16:30'],
  )
  assert.equal((sheet.rows[0].readings['16:30'] as { display: string }).display, '17:00停')
})

test('18:00 last fill slot is 16:30, later slots stay out of range', () => {
  assert.equal(lastSlotUpToAsOf(weekday, '18:00'), '16:30')
  assert.deepEqual(
    slotsUpToAsOf(weekday, '18:00').map((slot) => slot.key),
    ['07:30', '10:30', '13:30', '16:30'],
  )
})

test('interim sheets blank uncopied fallback cells and keep actual, labels, or filled estimates', () => {
  const next = blankInterimUncopiedCells(
    {
      '13:30': { display: '-18.0', source: 'actual' },
      '16:30': { display: '-18.0', source: 'set_point' },
      '10:30': { display: 'NIL', source: 'label' },
      '07:30': { display: '-17.6', source: 'estimated' },
      '19:30': { display: '-18.0', source: 'previous' },
      '21:30': { display: '-18.0', source: 'confirmed' },
    },
    ['07:30', '10:30', '13:30', '16:30'],
  )
  assert.equal((next['13:30'] as { display: string }).display, '-18.0')
  assert.equal((next['10:30'] as { display: string }).display, 'NIL')
  assert.equal((next['07:30'] as { display: string }).display, '-17.6')
  assert.equal((next['16:30'] as { display: string; source: string }).display, '')
  assert.equal((next['16:30'] as { source: string }).source, 'blank')
  assert.equal((next['19:30'] as { display: string }).display, '-18.0')
})

test('skip-fill interim blanks confirmed and no_source fallbacks', () => {
  const next = blankInterimUncopiedCells(
    {
      '13:30': { display: '-18.0', source: 'confirmed' },
      '16:30': { display: '', source: 'no_source' },
    },
    ['13:30', '16:30'],
  )
  assert.equal((next['13:30'] as { source: string }).source, 'blank')
  assert.equal((next['16:30'] as { source: string }).source, 'blank')
})

test('applyCustomerSheetAsOf blanks uncopied cells on the interim sheet', () => {
  const sheet = applyCustomerSheetAsOf(
    weekday,
    [
      {
        container_no: 'TEST123',
        readings: {
          '16:30': { display: '-18.0', source: 'set_point' },
          '19:30': { display: '-18.0', source: 'set_point' },
        },
      },
    ],
    '18:00',
  )
  assert.equal((sheet.rows[0].readings['16:30'] as { source: string }).source, 'blank')
  assert.deepEqual(
    sheet.columns.map((column) => column.key),
    ['07:30', '10:30', '13:30', '16:30'],
  )
})

test('missing readings after as-of are ignored', () => {
  const missing = missingReadingsUpToAsOf(
    [
      { slot: '16:30', container_no: 'A' },
      { slot: '19:30', container_no: 'A' },
    ],
    '18:00',
  )
  assert.deepEqual(missing, [{ slot: '16:30', container_no: 'A' }])
})
