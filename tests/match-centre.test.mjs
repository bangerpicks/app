import test from 'node:test'
import assert from 'node:assert/strict'
import {
  formatEventMinute,
  lastGoalEvent,
  shouldShowHalftimeScore,
  sortAbsences,
} from '../src/lib/match-centre.mjs'

test('shouldShowHalftimeScore waits until the second half', () => {
  assert.equal(shouldShowHalftimeScore('1H'), false)
  assert.equal(shouldShowHalftimeScore('HT'), false)
  assert.equal(shouldShowHalftimeScore('2H'), true)
  assert.equal(shouldShowHalftimeScore('FT'), true)
  assert.equal(shouldShowHalftimeScore('AET'), true)
  assert.equal(shouldShowHalftimeScore('PEN'), true)
})

test('formatEventMinute includes stoppage time', () => {
  assert.equal(formatEventMinute(45, 2), "45+2'")
  assert.equal(formatEventMinute(23, null), "23'")
  assert.equal(formatEventMinute(undefined, 2), '')
})

test('sortAbsences puts missing players ahead of questionable ones', () => {
  const sorted = sortAbsences([
    { name: 'Zed', type: 'Questionable' },
    { name: 'Ann', type: 'Missing Fixture' },
    { name: 'Bea', type: 'Missing Fixture' },
  ])
  assert.deepEqual(
    sorted.map((absence) => absence.name),
    ['Ann', 'Bea', 'Zed']
  )
})

test('lastGoalEvent skips a missed penalty and keeps the latest goal', () => {
  const goal = lastGoalEvent([
    { type: 'Goal', detail: 'Normal Goal', playerName: 'Salah', minute: 10 },
    { type: 'Goal', detail: 'Missed Penalty', playerName: 'Diaz', minute: 20 },
    { type: 'Goal', detail: 'Own Goal', playerName: 'Dias', minute: 40 },
  ])
  assert.equal(goal.playerName, 'Dias')
  assert.equal(goal.detail, 'Own Goal')
})
