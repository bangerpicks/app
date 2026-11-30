import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'
import type { CompetitionDocument, CompetitionSlateMode, CompetitionVisibility } from '@/types/competition'
import type { APIFootballFixture } from './api-football'

export type HostCreateCompetitionPayload = {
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

export type HostUpdateCompetitionPayload = {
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

export type HostGameweekPayload = {
  competitionId: string
  gameweekId?: string
  name: string
  description?: string
  startDateMs: number
  endDateMs: number
  lockAtMs: number
  fixtureIds: number[]
  fixtures: APIFootballFixture[]
}

export async function hostCreateCompetition(
  payload: HostCreateCompetitionPayload
): Promise<{ competitionId: string; joinCode?: string }> {
  const fn = httpsCallable<
    HostCreateCompetitionPayload,
    { ok: true; competitionId: string; joinCode?: string }
  >(functions, 'hostCreateCompetition')
  const res = await fn(payload)
  return { competitionId: res.data.competitionId, joinCode: res.data.joinCode }
}

export async function hostUpdateCompetition(payload: HostUpdateCompetitionPayload): Promise<void> {
  const fn = httpsCallable<HostUpdateCompetitionPayload, { ok: true }>(
    functions,
    'hostUpdateCompetition'
  )
  await fn(payload)
}

export async function hostArchiveCompetition(competitionId: string): Promise<void> {
  const fn = httpsCallable<{ competitionId: string }, { ok: true }>(
    functions,
    'hostArchiveCompetition'
  )
  await fn({ competitionId })
}

export async function hostListMyCompetitions(): Promise<CompetitionDocument[]> {
  const fn = httpsCallable<unknown, { items: CompetitionDocument[] }>(
    functions,
    'hostListMyCompetitions'
  )
  const res = await fn({})
  return res.data.items ?? []
}

export async function hostSaveGameweek(
  payload: HostGameweekPayload
): Promise<{ gameweekId: string }> {
  const fn = httpsCallable<HostGameweekPayload, { ok: true; gameweekId: string }>(
    functions,
    'hostSaveGameweek'
  )
  const res = await fn(payload)
  return { gameweekId: res.data.gameweekId }
}

export async function hostPublishGameweek(
  competitionId: string,
  gameweekId: string
): Promise<void> {
  const fn = httpsCallable<{ competitionId: string; gameweekId: string }, { ok: true }>(
    functions,
    'hostPublishGameweek'
  )
  await fn({ competitionId, gameweekId })
}

export type HostGameweekSummary = {
  gameweekId: string
  name: string
  status: string
  updatedAt?: { toMillis?: () => number }
}

export async function hostListGameweeks(competitionId: string): Promise<HostGameweekSummary[]> {
  const fn = httpsCallable<{ competitionId: string }, { items: HostGameweekSummary[] }>(
    functions,
    'hostListGameweeks'
  )
  const res = await fn({ competitionId })
  return res.data.items ?? []
}

export async function hostSearchFixtures(params: {
  from: string
  to: string
  competitionId?: string
  league?: number
  season?: number
  timezone?: string
}): Promise<APIFootballFixture[]> {
  const fn = httpsCallable<typeof params, { fixtures: APIFootballFixture[] }>(
    functions,
    'hostSearchFixtures'
  )
  const res = await fn(params)
  return res.data.fixtures ?? []
}