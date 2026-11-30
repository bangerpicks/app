import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildLiveFixturePatch,
  extractMatchCentreLive,
  matchCentreLiveSig,
  slimApiFootballFixture,
} from '../lib/slim-fixture.js'
import {
  extractComparison,
  extractFormationForTeam,
  needsPickToolRefresh,
  picksAreOpen,
  readLastFixtureId,
  splitAbsencesByFixture,
  PICK_ABSENCE_MAX_AGE_MS,
} from '../lib/match-dossier.js'

function baseFixture(overrides = {}) {
  return {
    fixture: {
      id: 10,
      referee: 'A Referee',
      timezone: 'UTC',
      date: '2026-03-15T15:00:00Z',
      timestamp: 1773586800,
      venue: { id: 1, name: 'Stadium', city: 'City' },
      status: { long: 'First Half', short: '1H', elapsed: 23, extra: null },
    },
    league: {
      id: 39,
      name: 'Premier League',
      country: 'England',
      logo: '',
      flag: null,
      season: 2025,
      round: 'Regular Season - 12',
    },
    teams: {
      home: { id: 33, name: 'Home', logo: '', winner: null },
      away: { id: 34, name: 'Away', logo: '', winner: null },
    },
    goals: { home: 1, away: 0 },
    score: {
      halftime: { home: null, away: null },
      fulltime: { home: null, away: null },
      extratime: { home: null, away: null },
      penalty: { home: null, away: null },
    },
    ...overrides,
  }
}

describe('extractMatchCentreLive', () => {
  it('keeps a goal and a yellow and drops player match stats', () => {
    const live = extractMatchCentreLive(
      baseFixture({
        events: [
          {
            time: { elapsed: 23, extra: null },
            team: { id: 33 },
            player: { id: 9, name: 'Salah' },
            assist: { id: 11, name: 'Diaz' },
            type: 'Goal',
            detail: 'Normal Goal',
          },
          {
            time: { elapsed: 40, extra: 1 },
            team: { id: 34 },
            player: { id: 4, name: 'Dias' },
            assist: { id: null, name: null },
            type: 'Card',
            detail: 'Yellow Card',
          },
        ],
        players: [{ player: { id: 9, name: 'Salah' }, statistics: [{ games: { rating: '8.4' } }] }],
        lineups: [
          {
            team: { id: 33 },
            formation: '4-3-3',
            coach: { name: 'Slot' },
            startXI: [{ player: { id: 1, name: 'Alisson', number: 1, pos: 'G', grid: '1:1' } }],
            substitutes: [],
          },
        ],
        statistics: [
          {
            team: { id: 33 },
            statistics: [
              { type: 'Ball Possession', value: '55%' },
              { type: 'Shots on Goal', value: 4 },
              { type: 'expected_goals', value: '1.2' },
            ],
          },
        ],
      })
    )

    assert.equal(live.events.length, 2)
    assert.equal(live.events[0].playerName, 'Salah')
    assert.equal(live.events[0].assistName, 'Diaz')
    assert.equal(live.events[1].type, 'Card')
    assert.equal(live.events[1].extra, 1)
    assert.equal(live.statistics.home.possession, '55%')
    assert.equal(live.statistics.home.shotsOnGoal, 4)
    assert.equal(JSON.stringify(live).includes('8.4'), false)
    assert.equal(JSON.stringify(live).includes('expected_goals'), false)
    assert.equal(Object.prototype.hasOwnProperty.call(live, 'players'), false)
    assert.equal(live.lineups.confirmed, false)
    assert.equal(live.lineups.home.formation, '4-3-3')
  })

  it('confirms the XI only when both sides have a startXI', () => {
    const player = (id, grid) => ({ player: { id, name: `P${id}`, number: id, pos: 'M', grid } })
    const live = extractMatchCentreLive(
      baseFixture({
        lineups: [
          {
            team: { id: 33 },
            formation: '4-3-3',
            coach: { name: 'Home Coach' },
            startXI: [player(1, '1:1')],
            substitutes: [{ player: { id: 12, name: 'Sub', number: 12, pos: 'F' } }],
          },
          {
            team: { id: 34 },
            formation: '3-5-2',
            coach: { name: 'Away Coach' },
            startXI: [player(2, '1:1')],
            substitutes: [],
          },
        ],
      })
    )
    assert.equal(live.lineups.confirmed, true)
    assert.equal(live.lineups.away.formation, '3-5-2')
    assert.equal(live.lineups.home.subs[0].name, 'Sub')
  })
})

describe('slimApiFootballFixture', () => {
  it('does not copy events, lineups, statistics, or players', () => {
    const slim = slimApiFootballFixture(
      baseFixture({
        events: [{ type: 'Goal' }],
        lineups: [{ formation: '4-3-3' }],
        statistics: [{ team: { id: 33 } }],
        players: [{ id: 1 }],
      })
    )
    assert.equal(slim.events, undefined)
    assert.equal(slim.lineups, undefined)
    assert.equal(slim.statistics, undefined)
    assert.equal(slim.players, undefined)
    assert.equal(slim.goals.home, 1)
  })
})

describe('buildLiveFixturePatch', () => {
  it('writes a new card when the score is unchanged and keeps absences', () => {
    const existing = baseFixture()
    const withCard = baseFixture({
      events: [
        {
          time: { elapsed: 40, extra: null },
          team: { id: 34 },
          player: { id: 4, name: 'Dias' },
          type: 'Card',
          detail: 'Yellow Card',
        },
      ],
    })
    const stored = {
      events: [],
      lineups: { confirmed: false, home: null, away: null },
      statistics: null,
      absences: {
        home: [
          {
            playerId: 7,
            name: 'Out',
            photo: 'https://media.api-sports.io/football/players/7.png',
            type: 'Missing Fixture',
            reason: 'Suspended',
          },
        ],
        away: [],
      },
      absencesCheckedAt: 'stamp',
      comparison: null,
      formations: null,
    }
    const first = buildLiveFixturePatch(existing, stored, existing)
    assert.equal(first, null)

    const patch = buildLiveFixturePatch(existing, stored, withCard)
    assert.ok(patch)
    assert.equal(patch.fixture, undefined)
    assert.equal(patch.matchCentre.events[0].playerName, 'Dias')
    assert.equal(patch.matchCentre.absences.home[0].reason, 'Suspended')
    assert.equal(patch.matchCentre.absencesCheckedAt, 'stamp')
    assert.notEqual(matchCentreLiveSig(extractMatchCentreLive(existing)), matchCentreLiveSig(extractMatchCentreLive(withCard)))
  })
})

describe('dossier extracts', () => {
  it('splits injuries onto the matching fixture and ignores suspensions as a separate feed', () => {
    const grouped = splitAbsencesByFixture(
      {
        response: [
          {
            player: { id: 7, name: 'Out', type: 'Missing Fixture', reason: 'Suspended', photo: null },
            team: { id: 33 },
            fixture: { id: 10 },
          },
          {
            player: { id: 8, name: 'Doubt', type: 'Questionable', reason: 'Knee' },
            team: { id: 34 },
            fixture: { id: 10 },
          },
          {
            player: { id: 9, name: 'Other', type: 'Missing Fixture', reason: 'Illness' },
            team: { id: 1 },
            fixture: { id: 99 },
          },
        ],
      },
      [{ fixtureId: 10, homeTeamId: 33, awayTeamId: 34 }]
    )
    const row = grouped.get(10)
    assert.equal(row.home[0].reason, 'Suspended')
    assert.equal(row.home[0].photo, 'https://media.api-sports.io/football/players/7.png')
    assert.equal(row.away[0].type, 'Questionable')
    assert.equal(grouped.has(99), false)
  })

  it('stores comparison and head-to-head counts without the winner percent', () => {
    const comparison = extractComparison(
      {
        response: [
          {
            predictions: { percent: { home: '70%', draw: '20%', away: '10%' }, advice: 'Home' },
            comparison: {
              form: { home: '60%', away: '40%' },
              att: { home: '55%', away: '45%' },
              def: { home: '50%', away: '50%' },
            },
            h2h: [
              { teams: { home: { id: 33 }, away: { id: 34 } }, goals: { home: 2, away: 1 } },
              { teams: { home: { id: 34 }, away: { id: 33 } }, goals: { home: 0, away: 0 } },
              { teams: { home: { id: 34 }, away: { id: 33 } }, goals: { home: 1, away: 0 } },
            ],
          },
        ],
      },
      33,
      34
    )
    assert.equal(comparison.form.home, '60%')
    assert.equal(comparison.attack.away, '45%')
    assert.equal(comparison.h2h.homeWins, 1)
    assert.equal(comparison.h2h.draws, 1)
    assert.equal(comparison.h2h.awayWins, 1)
    assert.equal(JSON.stringify(comparison).includes('advice'), false)
    assert.equal(JSON.stringify(comparison).includes('70%'), false)
  })

  it('reads the formation from the team last finished match', () => {
    const payload = {
      response: [
        {
          fixture: { id: 900 },
          lineups: [
            { team: { id: 33 }, formation: '4-2-3-1' },
            { team: { id: 34 }, formation: '3-5-2' },
          ],
        },
      ],
    }
    assert.equal(readLastFixtureId({ response: [{ fixture: { id: 900 } }] }), 900)
    assert.equal(extractFormationForTeam(payload, 33), '4-2-3-1')
    assert.equal(extractFormationForTeam(payload, 34), '3-5-2')
    assert.equal(extractFormationForTeam(payload, 99), null)
  })

  it('refreshes pick tools while the slate is open, including days before kickoff', () => {
    const now = Date.parse('2026-03-12T12:00:00Z')
    const lock = Date.parse('2026-03-15T11:00:00Z')
    assert.equal(picksAreOpen(lock, now), true)
    assert.equal(picksAreOpen(lock, lock + 1000), false)
    assert.equal(needsPickToolRefresh(true, 'NS', null, now, PICK_ABSENCE_MAX_AGE_MS), true)
    assert.equal(
      needsPickToolRefresh(true, 'NS', now - 5 * 60 * 60 * 1000, now, PICK_ABSENCE_MAX_AGE_MS),
      true
    )
    assert.equal(
      needsPickToolRefresh(true, 'NS', now - 60 * 60 * 1000, now, PICK_ABSENCE_MAX_AGE_MS),
      false
    )
    assert.equal(needsPickToolRefresh(false, 'NS', null, now, PICK_ABSENCE_MAX_AGE_MS), false)
    assert.equal(needsPickToolRefresh(true, 'FT', null, now, PICK_ABSENCE_MAX_AGE_MS), false)
    assert.equal(needsPickToolRefresh(true, '1H', null, now, PICK_ABSENCE_MAX_AGE_MS), false)
  })
})
