import assert from 'node:assert/strict'
import test from 'node:test'
import { loadLatestRemarks, remarkAsOf } from './fridge-remarks.ts'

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

test('loadLatestRemarks keeps the single latest row returned for each container', async () => {
  const asked: string[] = []
  const notes = await loadLatestRemarks(['a', 'b'], async (logId) => {
    asked.push(logId)
    return {
      data: [{ fridge_log_id: logId, business_date: '2026-12-09', remark: logId === 'a' ? '漏水' : '' }],
      error: null,
    }
  })
  assert.deepEqual(asked.sort(), ['a', 'b'])
  assert.equal(notes.find((n) => n.fridge_log_id === 'a')?.remark, '漏水')
  assert.equal(notes.find((n) => n.fridge_log_id === 'b')?.remark, '')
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
