/**
 * API-Football Fixture interface (shared between scheduled jobs and admin proxy)
 */
export interface APIFootballFixture {
  fixture: {
    id: number
    referee: string | null
    timezone: string
    date: string
    timestamp: number
    venue: {
      id: number | null
      name: string
      city: string
    }
    status: {
      long: string
      short: string
      elapsed: number | null
      extra?: number | null
    }
  }
  league: {
    id: number
    name: string
    country: string
    logo: string
    flag: string | null
    season: number
    round: string
  }
  teams: {
    home: {
      id: number
      name: string
      logo: string
      winner: boolean | null
    }
    away: {
      id: number
      name: string
      logo: string
      winner: boolean | null
    }
  }
  goals: {
    home: number | null
    away: number | null
  }
  score: {
    halftime: {
      home: number | null
      away: number | null
    }
    fulltime: {
      home: number | null
      away: number | null
    }
    extratime: {
      home: number | null
      away: number | null
    }
    penalty: {
      home: number | null
      away: number | null
    }
  }
  events?: APIFootballEvent[]
  lineups?: APIFootballLineup[]
  statistics?: APIFootballTeamStatistics[]
  /** Present on ids= responses. Never persisted. */
  players?: unknown[]
}

export interface APIFootballEvent {
  time?: { elapsed?: number | null; extra?: number | null }
  team?: { id?: number | null }
  player?: { id?: number | null; name?: string | null }
  assist?: { id?: number | null; name?: string | null }
  type?: string | null
  detail?: string | null
}

export interface APIFootballLineupPlayer {
  player?: {
    id?: number | null
    name?: string | null
    number?: number | null
    pos?: string | null
    grid?: string | null
  }
}

export interface APIFootballLineup {
  team?: { id?: number | null }
  formation?: string | null
  startXI?: APIFootballLineupPlayer[]
  substitutes?: APIFootballLineupPlayer[]
  coach?: { name?: string | null }
}

export interface APIFootballTeamStatistics {
  team?: { id?: number | null }
  statistics?: Array<{ type?: string | null; value?: string | number | null }>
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

export interface MatchCentreLive {
  events: MatchCentreEvent[]
  lineups: {
    confirmed: boolean
    home: MatchCentreLineupSide | null
    away: MatchCentreLineupSide | null
  }
  statistics: {
    home: MatchCentreStatSide
    away: MatchCentreStatSide
  } | null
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

export interface MatchCentreFormations {
  home: string | null
  away: string | null
}

export interface MatchCentreRecord extends MatchCentreLive {
  absences: { home: MatchCentreAbsence[]; away: MatchCentreAbsence[] }
  comparison: MatchCentreComparison | null
  formations: MatchCentreFormations | null
  absencesCheckedAt?: unknown
  comparisonCheckedAt?: unknown
  formationsCheckedAt?: unknown
}
