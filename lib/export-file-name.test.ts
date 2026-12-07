import assert from 'node:assert/strict'
import test from 'node:test'
import { exportFileName } from './export-file-name.ts'

test('customer fridge export uses customer, type, yard, and ISO date', () => {
  assert.equal(
    exportFileName({ customer: '亞洲', type: '雪櫃表', yard: 'K', date: '2026-12-03' }, 'pdf'),
    '亞洲 雪櫃表 K 2026-12-03.pdf',
  )
})

test('customer transfer export uses 過貨資料', () => {
  assert.equal(
    exportFileName({ customer: '溢達', type: '過貨資料', yard: 'K', date: '2026-12-03' }, 'pdf'),
    '溢達 過貨資料 K 2026-12-03.pdf',
  )
})

test('yard sheets omit the customer', () => {
  assert.equal(exportFileName({ type: '油表', yard: 'K', date: '2026-12-03' }, 'pdf'), '油表 K 2026-12-03.pdf')
  assert.equal(exportFileName({ type: '雪櫃表', yard: 'K', date: '2026-12-03' }, 'xls'), '雪櫃表 K 2026-12-03.xls')
})
