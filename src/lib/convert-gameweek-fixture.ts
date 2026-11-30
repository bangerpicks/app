import type { FormResult, MatchCardData, MatchCentre } from '@/types/dashboard'
import type { GameweekFixtureData } from '@/lib/admin'
import { formatMatchKickoffTime } from '@/lib/locale-format'
import {
  mapApiFootballStatusToMatchStatus,
  venueFromApiFootball,
} from '@/lib/match-card-display'
import { marketOddsFromFirestoreData } from '@/lib/market-odds-firestore'
import { matchCentreFromFirestore } from '@/lib/match-centre.mjs'
import type { Locale } from '@/i18n/config'

export interface MatchCardTeamContext {
  positions?: Map<number, number>
  forms?: Map<number, FormResult[]>
}

function readMatchCentre(data: unknown): MatchCentre | undefined {
  const parsed = matchCentreFromFirestore(data) as MatchCentre | null
  return parsed ?? undefined
}

function pairScore(
  home: number | null | undefined,
  away: number | null | undefined
): { home: number; away: number } | undefined {
  if (typeof home !== 'number' || typeof away !== 'number') return undefined
  return { home, away }
}

export function convertGameweekFixtureToMatchCard(
  fixtureData: GameweekFixtureData,
  locale: Locale = 'en',
  teamContext?: MatchCardTeamContext
): MatchCardData {
  const fixture = fixtureData.fixture.fixture
  const fixtureDate = new Date(fixture.date)
  const matchStatus = mapApiFootballStatusToMatchStatus(fixture.status.short)
  const positions = teamContext?.positions
  const forms = teamContext?.forms
  const extra = fixture.status.extra

  return {
    fixtureId: fixtureData.fixtureId,
    league: {
      id: fixtureData.league.id,
      name: fixtureData.league.name,
      logo: fixtureData.league.logo,
    },
    venue: venueFromApiFootball(fixture.venue),
    date: fixtureDate,
    time: formatMatchKickoffTime(fixtureDate, locale),
    homeTeam: {
      id: fixtureData.teams.home.id,
      name: fixtureData.teams.home.name,
      logo: fixtureData.teams.home.logo,
      position: positions?.get(fixtureData.teams.home.id),
      form: forms?.get(fixtureData.teams.home.id) || [],
    },
    awayTeam: {
      id: fixtureData.teams.away.id,
      name: fixtureData.teams.away.name,
      logo: fixtureData.teams.away.logo,
      position: positions?.get(fixtureData.teams.away.id),
      form: forms?.get(fixtureData.teams.away.id) || [],
    },
    matchStatus,
    statusShort: fixture.status.short,
    minute: fixture.status.elapsed ?? undefined,
    stoppageTime: typeof extra === 'number' && extra > 0 ? extra : undefined,
    score: pairScore(fixtureData.fixture.goals.home, fixtureData.fixture.goals.away),
    halftimeScore: pairScore(
      fixtureData.fixture.score?.halftime?.home,
      fixtureData.fixture.score?.halftime?.away
    ),
    referee: fixture.referee?.trim() || undefined,
    round: fixtureData.fixture.league?.round?.trim() || undefined,
    matchCentre: readMatchCentre(fixtureData.matchCentre),
    whyItMatters: fixtureData.whyItMatters,
    whyItMatters_esMX: fixtureData.whyItMatters_esMX,
    officialPick: fixtureData.officialPick,
    officialConfidence: fixtureData.officialConfidence,
    marketOdds: marketOddsFromFirestoreData(fixtureData.marketOdds),
  }
}