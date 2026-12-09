import assert from 'node:assert/strict'
import test from 'node:test'
import { remarkAsOf } from './fridge-remarks.ts'

test('remarkAsOf carries the latest earlier remark onto a day with no note', () => {
  const notes = remarkAsOf(
    [{ fridge_log_id: 'a', business_date: '2026-12-08', remark: '漏水' }],
    '2026-12-09',
  )
  assert.equal(notes.get('a'), '漏水')
})

test('remarkAsOf keeps an older day on its own text after a later edit', () => {
  const notes = [
    { fridge_log_id: 'a', business_date: '2026-12-08', remark: '漏水' },
    { fridge_log_id: 'a', business_date: '2026-12-09', remark: '已修' },
  ]
  assert.equal(remarkAsOf(notes, '2026-12-08').get('a'), '漏水')
  assert.equal(remarkAsOf(notes, '2026-12-09').get('a'), '已修')
  assert.equal(remarkAsOf(notes, '2026-12-10').get('a'), '已修')
})

test('remarkAsOf treats a cleared remark as blank from that day on', () => {
  const notes = [
    { fridge_log_id: 'a', business_date: '2026-12-08', remark: '漏水' },
    { fridge_log_id: 'a', business_date: '2026-12-09', remark: '' },
  ]
  assert.equal(remarkAsOf(notes, '2026-12-08').get('a'), '漏水')
  assert.equal(remarkAsOf(notes, '2026-12-09').get('a'), '')
  assert.equal(remarkAsOf(notes, '2026-12-10').get('a'), '')
})
