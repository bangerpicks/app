import type {
  MatchCentreAbsence,
  MatchCentreComparison,
  MatchCentreFormations,
} from './api-football-types'
import { FINISHED_STATUSES } from './fixture-window'

/** How often to re-check pick tools while the slate is still open. */
export const PICK_ABSENCE_MAX_AGE_MS = 4 * 60 * 60 * 1000
export const PICK_COMPARISON_MAX_AGE_MS = 12 * 60 * 60 * 1000
export const PICK_FORMATION_MAX_AGE_MS = 24 * 60 * 60 * 1000

const IN_PLAY = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isDossierStale(checkedAtMs: number | null, nowMs: number, maxAgeMs: number): boolean {
  if (checkedAtMs == null) return true
  return nowMs - checkedAtMs >= maxAgeMs
}

export function picksAreOpen(lockMs: number | null, nowMs: number, forceOpen = false): boolean {
  if (forceOpen) return true
  if (lockMs == null) return true
  return nowMs < lockMs
}

/** Injuries, suspensions, last formation, and comparison are for open picks, not kickoff. */
export function needsPickToolRefresh(
  picksOpen: boolean,
  statusShort: string | null,
  checkedAtMs: number | null,
  nowMs: number,
  maxAgeMs: number
): boolean {
  if (!picksOpen) return false
  const status = statusShort ?? ''
  if (FINISHED_STATUSES.has(status) || IN_PLAY.has(status)) return false
  return isDossierStale(checkedAtMs, nowMs, maxAgeMs)
}

export function lastFormationCacheKey(teamId: number): string {
  return String(teamId)
}

function responseBody(payload: unknown): unknown {
  if (isRecord(payload) && 'response' in payload) return payload.response
  return payload
}

function readPair(value: unknown): { home: string; away: string } | null {
  if (!isRecord(value)) return null
  if (typeof value.home !== 'string' || typeof value.away !== 'string') return null
  if (!value.home.trim() && !value.away.trim()) return null
  return { home: value.home, away: value.away }
}

export function countHeadToHead(
  fixtures: unknown,
  homeTeamId: number,
  awayTeamId: number
): MatchCentreComparison['h2h'] {
  const counts = { homeWins: 0, draws: 0, awayWins: 0 }
  if (!Array.isArray(fixtures)) return counts
  for (const row of fixtures) {
    if (!isRecord(row) || !isRecord(row.teams) || !isRecord(row.goals)) continue
    const home = isRecord(row.teams.home) ? row.teams.home : null
    const away = isRecord(row.teams.away) ? row.teams.away : null
    const homeGoals = row.goals.home
    const awayGoals = row.goals.away
    if (typeof homeGoals !== 'number' || typeof awayGoals !== 'number') continue
    const homeId = typeof home?.id === 'number' ? home.id : null
    const awayId = typeof away?.id === 'number' ? away.id : null
    if (homeGoals === awayGoals) {
      counts.draws += 1
      continue
    }
    const winnerId = homeGoals > awayGoals ? homeId : awayId
    if (winnerId === homeTeamId) counts.homeWins += 1
    else if (winnerId === awayTeamId) counts.awayWins += 1
  }
  return counts
}

export function extractComparison(
  payload: unknown,
  homeTeamId: number,
  awayTeamId: number
): MatchCentreComparison | null {
  const body = responseBody(payload)
  const row = Array.isArray(body) ? body[0] : body
  if (!isRecord(row)) return null
  const comparison = isRecord(row.comparison) ? row.comparison : null
  const h2h = countHeadToHead(row.h2h, homeTeamId, awayTeamId)
  if (!comparison && h2h.homeWins + h2h.draws + h2h.awayWins === 0) return null
  return {
    form: comparison ? readPair(comparison.form) : null,
    attack: comparison ? readPair(comparison.att) : null,
    defence: comparison ? readPair(comparison.def) : null,
    h2h,
  }
}

export function readLastFixtureId(payload: unknown): number | null {
  const body = responseBody(payload)
  const row = Array.isArray(body) ? body[0] : body
  if (!isRecord(row) || !isRecord(row.fixture)) return null
  return typeof row.fixture.id === 'number' ? row.fixture.id : null
}

/** Formation from a fixture payload (ids= includes lineups). */
export function extractFormationForTeam(payload: unknown, teamId: number): string | null {
  const body = responseBody(payload)
  const rows = Array.isArray(body) ? body : body ? [body] : []
  for (const row of rows) {
    if (!isRecord(row) || !Array.isArray(row.lineups)) continue
    for (const lineup of row.lineups) {
      if (!isRecord(lineup) || !isRecord(lineup.team) || lineup.team.id !== teamId) continue
      if (typeof lineup.formation === 'string' && lineup.formation.trim()) return lineup.formation.trim()
    }
  }
  return null
}

function readAbsence(row: unknown): { fixtureId: number | null; teamId: number | null; absence: MatchCentreAbsence } | null {
  if (!isRecord(row) || !isRecord(row.player)) return null
  const type = row.player.type === 'Missing Fixture' || row.player.type === 'Questionable' ? row.player.type : null
  if (type == null || typeof row.player.id !== 'number' || typeof row.player.name !== 'string') return null
  const photo =
    typeof row.player.photo === 'string' && row.player.photo.startsWith('http')
      ? row.player.photo
      : `https://media.api-sports.io/football/players/${row.player.id}.png`
  const fixtureId = isRecord(row.fixture) && typeof row.fixture.id === 'number' ? row.fixture.id : null
  const teamId = isRecord(row.team) && typeof row.team.id === 'number' ? row.team.id : null
  return {
    fixtureId,
    teamId,
    absence: {
      playerId: row.player.id,
      name: row.player.name,
      photo,
      type,
      reason: typeof row.player.reason === 'string' ? row.player.reason : null,
    },
  }
}

export function splitAbsencesByFixture(
  payload: unknown,
  fixtures: Array<{ fixtureId: number; homeTeamId: number; awayTeamId: number }>
): Map<number, { home: MatchCentreAbsence[]; away: MatchCentreAbsence[] }> {
  const grouped = new Map<number, { home: MatchCentreAbsence[]; away: MatchCentreAbsence[] }>()
  const byId = new Map(fixtures.map((fixture) => [fixture.fixtureId, fixture]))
  for (const fixture of fixtures) {
    grouped.set(fixture.fixtureId, { home: [], away: [] })
  }
  const body = responseBody(payload)
  if (!Array.isArray(body)) return grouped
  for (const row of body) {
    const parsed = readAbsence(row)
    if (!parsed || parsed.fixtureId == null) continue
    const fixture = byId.get(parsed.fixtureId)
    const bucket = grouped.get(parsed.fixtureId)
    if (!fixture || !bucket || parsed.teamId == null) continue
    if (parsed.teamId === fixture.homeTeamId) bucket.home.push(parsed.absence)
    else if (parsed.teamId === fixture.awayTeamId) bucket.away.push(parsed.absence)
  }
  return grouped
}

export function readTimestampMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis()
  }
  return null
}

export function formationsFromCache(
  cache: Record<string, { formation?: string | null }>,
  homeKey: string,
  awayKey: string
): MatchCentreFormations | null {
  if (!Object.prototype.hasOwnProperty.call(cache, homeKey) || !Object.prototype.hasOwnProperty.call(cache, awayKey)) {
    return null
  }
  const home = cache[homeKey]?.formation
  const away = cache[awayKey]?.formation
  return {
    home: typeof home === 'string' ? home : null,
    away: typeof away === 'string' ? away : null,
  }
}
