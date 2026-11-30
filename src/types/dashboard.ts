import type { GameweekType } from '@/types/admin'

export type GameweekStatus = 'OPEN' | 'CLOSED' | 'UPCOMING' | 'COMPLETED'

export interface GameweekData {
  gameweekId: string
  name: string // "GAMEWEEK 5"
  playerCount: number // Total players who joined
  status: GameweekStatus
  deadline?: Date
  startDate?: Date
  endDate?: Date
  forceOpenForTesting?: boolean
  /** Admin slate type (flagship / league / cup). */
  type?: GameweekType
  description?: string
  weekNumber?: number
}

export type Prediction = 'H' | 'D' | 'A' // Home, Draw, Away
export type OfficialConfidence = 'Strong' | 'Lean' | 'Toss-up'
export type FormResult = 'W' | 'D' | 'L' // Win, Draw, Loss

export interface TeamInfo {
  id: number
  name: string
  logo: string
  position?: number // League table rank when known
  form: FormResult[] // Last 5 matches
}

export interface MatchVenue {
  name: string
  city: string
}

export interface MarketOddsDecimal {
  home: number
  draw: number
  away: number
}

export interface MarketImpliedPercents {
  home: number
  draw: number
  away: number
}

/** Pre-match 1X2 snapshot persisted on gameweek fixture docs. */
export interface MarketOddsSnapshot {
  source: 'api-football'
  betId: 1
  bookmakerId: number
  bookmakerName: string
  decimalOdds: MarketOddsDecimal
  impliedPercents: MarketImpliedPercents
  overround: number
  apiUpdatedAt?: string
}

export type MatchEventType = 'Goal' | 'Card' | 'Subst' | 'Var'
export type AbsenceType = 'Missing Fixture' | 'Questionable'

export interface MatchCentrePlayer {
  id: number
  name: string
  number: number | null
  pos: string | null
  grid: string | null
}

export interface MatchCentreLineupSide {
  formation: string | null
  coach: string | null
  startXI: MatchCentrePlayer[]
  subs: MatchCentrePlayer[]
}

export interface MatchCentreEvent {
  minute: number | null
  extra: number | null
  teamId: number | null
  type: MatchEventType
  detail: string | null
  playerId: number | null
  playerName: string | null
  assistName: string | null
}

export interface MatchCentreStatSide {
  possession: string | null
  shotsOnGoal: number | null
  totalShots: number | null
  corners: number | null
  fouls: number | null
  yellowCards: number | null
  redCards: number | null
}

export interface MatchCentreAbsence {
  playerId: number
  name: string
  photo: string
  type: AbsenceType
  reason: string | null
}

export interface MatchCentreComparison {
  form: { home: string; away: string } | null
  attack: { home: string; away: string } | null
  defence: { home: string; away: string } | null
  h2h: { homeWins: number; draws: number; awayWins: number }
}

export interface MatchCentre {
  events: MatchCentreEvent[]
  lineups: {
    confirmed: boolean
    home: MatchCentreLineupSide | null
    away: MatchCentreLineupSide | null
  } | null
  statistics: {
    home: MatchCentreStatSide
    away: MatchCentreStatSide
  } | null
  absences: {
    home: MatchCentreAbsence[]
    away: MatchCentreAbsence[]
  } | null
  comparison: MatchCentreComparison | null
  formations: {
    home: string | null
    away: string | null
  } | null
}

export interface MatchCardData {
  fixtureId: number
  league: {
    id: number
    name: string
    logo?: string
  }
  venue?: MatchVenue
  date: Date
  time: string // Formatted time
  homeTeam: TeamInfo
  awayTeam: TeamInfo
  userPrediction?: Prediction | null
  matchStatus?: string // NS, 1H, HT, 2H, FT, LIVE, etc.
  /** API-Football status.short, kept so HT score can tell 1H from 2H. */
  statusShort?: string
  minute?: number // Current minute of the match (for LIVE matches)
  stoppageTime?: number // Stoppage time in minutes (for LIVE matches)
  score?: {
    home: number
    away: number
  }
  halftimeScore?: {
    home: number
    away: number
  }
  referee?: string
  round?: string
  matchCentre?: MatchCentre
  whyItMatters?: string
  whyItMatters_esMX?: string
  officialPick?: Prediction
  officialConfidence?: OfficialConfidence
  marketOdds?: MarketOddsSnapshot
}

export type RankingView = 'this-week' | 'season' | 'hall-of-fame'

export interface MatchPrediction {
  fixtureId: number
  prediction: 'H' | 'D' | 'A' | null
  homeTeam: TeamInfo
  awayTeam: TeamInfo
  correct?: boolean | null // Whether the prediction was correct (null if not yet determined)
}

export interface RankingEntry {
  userId: string
  displayName: string
  points: number
  rank: number
  totalPredictions?: number
  correctPredictions?: number
  accuracy?: number // Percentage (0-100)
  isCurrentUser?: boolean
  /** Profile/favorite player photo URL for avatar display */
  photoURL?: string | null
  // All-time: composite score for sort/display
  allTimeScore?: number
  // Last week podium (for "Last week champion" etc.); only show when lastCompletedGameweekId === latest completed gameweek
  lastWeekPlace?: 1 | 2 | 3 | null
  lastCompletedGameweekId?: string | null
  // Weekly rankings fields
  matchPredictions?: MatchPrediction[]
  weeklyPoints?: number
  /** v1.2.11: picks from weeklyStandings: fixtureId -> { p, c } */
  standingsPicks?: Record<string, { p: string; c: boolean | null }> | null
}

export interface GameweekRankingData {
  gameweek: GameweekData
  fixtures: Array<{
    fixtureId: number
    homeTeam: TeamInfo
    awayTeam: TeamInfo
  }>
}

export interface PastGameweekOption {
  gameweekId: string
  name: string
}