import assert from 'node:assert/strict'
import test from 'node:test'
import {
  firstPendingIndex,
  initialSaveKey,
  nextPendingIndex,
  parseReadingInput,
} from './reading-walk.ts'

const ids = ['a', 'b', 'c', 'd']

test('next pending skips done containers and wraps', () => {
  const done = new Set(['b', 'c'])
  assert.equal(nextPendingIndex(done, ids, 0), 3)
  assert.equal(nextPendingIndex(done, ids, 3), 0)
  assert.equal(nextPendingIndex(new Set(['a', 'b', 'c', 'd']), ids, 1), null)
})

test('next pending does not stay on the current container', () => {
  assert.equal(nextPendingIndex(new Set(), ids, 1), 2)
  assert.equal(nextPendingIndex(new Set(['a', 'c', 'd']), ids, 1), null)
})

test('first pending falls back to the start when the round is finished', () => {
  assert.equal(firstPendingIndex(new Set(['a']), ids), 1)
  assert.equal(firstPendingIndex(new Set(ids), ids), 0)
})

test('parse temperature input', () => {
  assert.deepEqual(parseReadingInput(''), { ok: true, value: null, display: '' })
  assert.deepEqual(parseReadingInput('-'), { ok: true, value: null, display: '' })
  assert.deepEqual(parseReadingInput('18'), { ok: true, value: 18, display: '18.0' })
  assert.deepEqual(parseReadingInput('-18.24'), { ok: true, value: -18.2, display: '-18.2' })
  assert.equal(parseReadingInput('41').ok, false)
  assert.equal(parseReadingInput('-41').ok, false)
})

test('initial save key ignores an empty normal cell', () => {
  assert.equal(initialSaveKey(undefined), null)
  assert.equal(initialSaveKey({ value: null, status: 'normal' }), null)
  assert.equal(initialSaveKey({ value: -18, status: 'normal' }), '-18.0|normal')
  assert.equal(initialSaveKey({ value: null, status: 'alarm' }), '|alarm')
})
