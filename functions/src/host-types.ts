export interface HostLimits {
  betaClaimEnabled: boolean
  defaultMaxMembers: number
  maxCompetitionsPerHost: number
  fixtureSearchDailyCap: number
  maxDraftRoundsPerCompetition: number
}

export type CompetitionSlateMode = 'manual' | 'league_assisted'
export type CompetitionVisibility = 'public' | 'unlisted'
export type CompetitionStatus = 'active' | 'paused' | 'archived'

export interface HostCreateCompetitionInput {
  displayName: string
  displayName_esMX?: string
  tagline?: string
  tagline_esMX?: string
  visibility?: CompetitionVisibility
  slateMode: CompetitionSlateMode
  followedLeagueId?: number
  followedLeagueSeason?: number
  hostTimezone?: string
  joinCode?: string
  joinCodeEnabled?: boolean
}

export interface HostUpdateCompetitionInput {
  competitionId: string
  displayName?: string
  displayName_esMX?: string
  tagline?: string
  tagline_esMX?: string
  visibility?: CompetitionVisibility
  slateMode?: CompetitionSlateMode
  followedLeagueId?: number | null
  followedLeagueSeason?: number | null
  hostTimezone?: string | null
  joinCode?: string | null
  joinCodeEnabled?: boolean
  status?: 'active' | 'paused'
}

export interface HostGameweekInput {
  competitionId: string
  gameweekId?: string
  name: string
  description?: string
  startDateMs: number
  endDateMs: number
  lockAtMs: number
  fixtureIds: number[]
  fixtures: Array<Record<string, unknown>>
}