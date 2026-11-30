import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCommunityCompetitionId,
  isValidJoinCodeFormat,
  normalizeJoinCode,
  slugifyDisplayName,
} from '../src/host-competition-utils.ts'

test('slugifyDisplayName', () => {
  assert.equal(slugifyDisplayName('  My League! '), 'my-league')
})

test('buildCommunityCompetitionId', () => {
  const id = buildCommunityCompetitionId('Crew Cup', 'abc123XYZ')
  assert.match(id, /^community-crew-cup-abc123XY/)
})

test('join code normalize', () => {
  assert.equal(normalizeJoinCode(' ab-cd12 '), 'ABCD12')
  assert.equal(isValidJoinCodeFormat('ABCD'), true)
  assert.equal(isValidJoinCodeFormat('AB'), false)
})