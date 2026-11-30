import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import en from '../src/messages/en.json' with { type: 'json' }
import es from '../src/messages/es-MX.json' with { type: 'json' }
import {
  assertShareTemplatesExcludePickPlaceholders,
  buildGameweekShareMessage,
  buildGameweekShareUrl,
  pickHeadlineFixture,
  resolveShareStage,
  scoreHeadlineFixture,
  listTemplateKeysForStage,
  listAllShareTemplateKeys,
  getShareCopyFromMessages,
  FORBIDDEN_PICK_PLACEHOLDERS,
} from '../src/lib/gameweek-share.mjs'

/** @param {Partial<import('../src/types/dashboard').MatchCardData>} [patch] */
function fx(patch = {}) {
  return {
    fixtureId: patch.fixtureId ?? 1,
    league: { id: 1, name: 'Liga MX' },
    date: patch.date ?? new Date('2026-02-01T20:00:00Z'),
    time: '2:00 PM',
    homeTeam: patch.homeTeam ?? { id: 1, name: 'Club A', logo: '', form: [] },
    awayTeam: patch.awayTeam ?? { id: 2, name: 'Club B', logo: '', form: [] },
    matchStatus: patch.matchStatus ?? 'NS',
    ...patch,
  }
}

const ORIGIN = 'https://bangerpicks.com'

function copyFor(locale) {
  const messages = locale === 'es-MX' ? es : en
  return getShareCopyFromMessages(messages)
}

describe('gwShare message keys', () => {
  it('every template key exists in en and es-MX', () => {
    for (const key of listAllShareTemplateKeys()) {
      assert.equal(typeof en.gwShare[key], 'string', `en missing ${key}`)
      assert.ok(en.gwShare[key].trim().length > 0, `en empty ${key}`)
      assert.equal(typeof es.gwShare[key], 'string', `es-MX missing ${key}`)
      assert.ok(es.gwShare[key].trim().length > 0, `es-MX empty ${key}`)
    }
  })
})

describe('pickHeadlineFixture', () => {
  it('prefers derby editorial and unfinished fixtures', () => {
    const early = fx({
      fixtureId: 1,
      date: new Date('2026-02-01T18:00:00Z'),
      homeTeam: { id: 1, name: 'Early', logo: '', form: [] },
      awayTeam: { id: 2, name: 'Late', logo: '', form: [] },
    })
    const derby = fx({
      fixtureId: 2,
      date: new Date('2026-02-01T22:00:00Z'),
      whyItMatters: 'Regional derby with title implications',
      matchStatus: 'NS',
    })
    const finished = fx({
      fixtureId: 3,
      date: new Date('2026-02-01T12:00:00Z'),
      matchStatus: 'FT',
      whyItMatters: 'derby',
    })
    const pick = pickHeadlineFixture([early, finished, derby], 'en')
    assert.equal(pick?.fixtureId, 2)
  })

  it('tie on score picks earliest kickoff among unfinished', () => {
    const a = fx({ fixtureId: 10, date: new Date('2026-02-02T01:00:00Z') })
    const b = fx({ fixtureId: 11, date: new Date('2026-02-01T20:00:00Z') })
    assert.equal(pickHeadlineFixture([a, b], 'en')?.fixtureId, 11)
  })

  it('scores closer de-vigged odds higher', () => {
    const tossUp = fx({
      marketOdds: {
        decimalOdds: { home: 2.6, draw: 3.2, away: 2.7 },
        impliedPercents: { home: 38, draw: 31, away: 31 },
        bookmakerName: 'Pinnacle',
        source: 'api-football',
        betId: 1,
        bookmakerId: 1,
        overround: 1.02,
      },
    })
    const heavy = fx({
      marketOdds: {
        decimalOdds: { home: 1.2, draw: 6, away: 12 },
        impliedPercents: { home: 80, draw: 15, away: 5 },
        bookmakerName: 'Pinnacle',
        source: 'api-football',
        betId: 1,
        bookmakerId: 1,
        overround: 1.03,
      },
    })
    assert.ok(scoreHeadlineFixture(tossUp, 'en') > scoreHeadlineFixture(heavy, 'en'))
  })
})

describe('resolveShareStage', () => {
  it('maps display phases to share stages', () => {
    assert.equal(resolveShareStage('UPCOMING', false), 'upcoming')
    assert.equal(resolveShareStage('OPEN', false), 'openNoPicks')
    assert.equal(resolveShareStage('CLOSING_SOON', true), 'openPicked')
    assert.equal(resolveShareStage('LIVE', true), 'lockedLive')
    assert.equal(resolveShareStage('COMPLETED', false), 'completed')
  })
})

describe('buildGameweekShareMessage templates', () => {
  for (const locale of ['en', 'es-MX']) {
    const copy = copyFor(locale)
    assertShareTemplatesExcludePickPlaceholders(copy)

    for (const stage of [
      'upcoming',
      'openNoPicks',
      'openPicked',
      'lockedLive',
      'completed',
      'generic',
    ]) {
      it(`${locale} renders ${stage} variants`, () => {
        const keys = listTemplateKeysForStage(stage)
        const phaseByStage = {
          upcoming: 'UPCOMING',
          openNoPicks: 'OPEN',
          openPicked: 'OPEN',
          lockedLive: 'LIVE',
          completed: 'COMPLETED',
          generic: 'UPCOMING',
        }
        const fixtures = [
          fx({
            homeTeam: { id: 1, name: 'América', logo: '', form: [] },
            awayTeam: { id: 2, name: 'Chivas', logo: '', form: [] },
          }),
        ]
        keys.forEach((_, variantIndex) => {
          const text = buildGameweekShareMessage({
            fixtures: stage === 'generic' ? [] : fixtures,
            phase: phaseByStage[stage],
            hasPicks: stage === 'openPicked',
            lockAt: new Date('2026-02-03T02:00:00Z'),
            weekName: 'Week 5',
            competitionName: 'Liga MX',
            variantIndex,
            copy,
            locale,
            intlLocale: locale === 'es-MX' ? 'es-MX' : 'en-US',
            origin: ORIGIN,
            gameweekId: 'gw-5',
            referralCode: 'FRIEND',
          })
          const linkLine = text.split('\n').at(-1) ?? ''
          const body = text.slice(0, text.length - linkLine.length - 1)
          assert.match(linkLine, /^https:\/\/bangerpicks\.com\/(picks|join)\//)
          assert.equal(body.includes('{home}'), false)
          assert.ok(body.includes('Week 5'))
          if (stage !== 'generic' && stage !== 'upcoming' && stage !== 'completed') {
            assert.ok(body.includes('América'))
          }
        })
      })
    }
  }
})

describe('buildGameweekShareUrl', () => {
  it('uses picks link with ref when public', () => {
    const url = buildGameweekShareUrl({
      origin: ORIGIN,
      gameweekId: 'gw-1',
      referralCode: 'CODE1',
      useJoinLink: false,
    })
    assert.equal(url, `${ORIGIN}/picks/?id=gw-1&ref=CODE1`)
  })

  it('uses join link for private leagues with join code', () => {
    const url = buildGameweekShareUrl({
      origin: ORIGIN,
      gameweekId: 'gw-1',
      joinCode: 'liga99',
      useJoinLink: true,
      referralCode: 'CODE1',
    })
    assert.equal(url, `${ORIGIN}/join/?code=liga99`)
  })
})

describe('fallback and pick privacy', () => {
  it('falls back to template_fallback when a template key is missing from copy', () => {
    const copy = { ...copyFor('en'), template_openNoPicks_0: '' }
    const text = buildGameweekShareMessage({
      fixtures: [fx({})],
      phase: 'OPEN',
      hasPicks: false,
      lockAt: new Date('2026-02-03T02:00:00Z'),
      weekName: 'Week 1',
      competitionName: 'Liga MX',
      variantIndex: 0,
      copy,
      intlLocale: 'en-US',
      origin: ORIGIN,
      gameweekId: 'gw-x',
    })
    assert.ok(text.includes('Join me on Liga MX'))
    assert.ok(!text.includes('gwShare.'))
  })

  it('uses generic copy when there are no fixtures', () => {
    const text = buildGameweekShareMessage({
      fixtures: [],
      phase: 'OPEN',
      hasPicks: false,
      lockAt: null,
      weekName: 'Week 1',
      competitionName: 'Liga MX',
      variantIndex: 0,
      copy: copyFor('en'),
      intlLocale: 'en-US',
      origin: ORIGIN,
      gameweekId: 'gw-0',
    })
    assert.ok(text.includes('Banger Picks'))
    assert.ok(!text.includes(' v ') || text.includes('Join me'))
  })

  it('never embeds user H/D/A picks in rendered output', () => {
    const fixtures = [
      fx({
        userPrediction: 'H',
        homeTeam: { id: 1, name: 'Atlas', logo: '', form: [] },
        awayTeam: { id: 2, name: 'Puebla', logo: '', form: [] },
      }),
    ]
    const picks = new Map([[fixtures[0].fixtureId, 'H']])
    const text = buildGameweekShareMessage({
      fixtures,
      phase: 'OPEN',
      hasPicks: true,
      lockAt: new Date('2026-02-03T02:00:00Z'),
      weekName: 'Week 2',
      competitionName: 'Liga MX',
      variantIndex: 0,
      copy: copyFor('en'),
      intlLocale: 'en-US',
      origin: ORIGIN,
      gameweekId: 'gw-2',
    })
    for (const pick of picks.values()) {
      assert.ok(!new RegExp(`\\bpicked\\s+${pick}\\b`, 'i').test(text))
      assert.ok(!text.includes(`Pick: ${pick}`))
    }
    assertShareTemplatesExcludePickPlaceholders(copyFor('en'))
  })
})