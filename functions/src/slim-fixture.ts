import type {
  APIFootballEvent,
  APIFootballFixture,
  APIFootballLineup,
  APIFootballTeamStatistics,
  MatchCentreAbsence,
  MatchCentreComparison,
  MatchCentreEvent,
  MatchCentreFormations,
  MatchCentreLineupSide,
  MatchCentreLive,
  MatchCentrePlayer,
  MatchCentreRecord,
  MatchCentreStatSide,
  MatchEventType,
} from './api-football-types'

/** Client-facing fixture payload (no players, lineups, events, statistics). */
export function slimApiFootballFixture(full: APIFootballFixture): APIFootballFixture {
  return {
    fixture: full.fixture,
    league: full.league,
    teams: full.teams,
    goals: full.goals,
    score: full.score,
  }
}

export function fixtureLiveFieldsSig(fixture: APIFootballFixture): string {
  const s = fixture.fixture?.status
  const g = fixture.goals
  return JSON.stringify({
    st: s?.short,
    el: s?.elapsed ?? null,
    gh: g?.home ?? null,
    ga: g?.away ?? null,
  })
}

const EVENT_TYPES: Record<string, MatchEventType> = {
  goal: 'Goal',
  card: 'Card',
  subst: 'Subst',
  substitution: 'Subst',
  var: 'Var',
}

const STAT_FIELDS: Record<string, keyof MatchCentreStatSide> = {
  'Ball Possession': 'possession',
  'Shots on Goal': 'shotsOnGoal',
  'Total Shots': 'totalShots',
  'Corner Kicks': 'corners',
  Fouls: 'fouls',
  'Yellow Cards': 'yellowCards',
  'Red Cards': 'redCards',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value))
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue)
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value).sort()) {
    out[key] = sortValue(value[key])
  }
  return out
}

function emptyStats(): MatchCentreStatSide {
  return {
    possession: null,
    shotsOnGoal: null,
    totalShots: null,
    corners: null,
    fouls: null,
    yellowCards: null,
    redCards: null,
  }
}

function emptyLive(): MatchCentreLive {
  return {
    events: [],
    lineups: { confirmed: false, home: null, away: null },
    statistics: null,
  }
}

function canonicalEventType(value: unknown): MatchEventType | null {
  if (typeof value !== 'string') return null
  return EVENT_TYPES[value.trim().toLowerCase()] ?? null
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function readId(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readStatNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value)
  }
  return null
}

function readPlayers(rows: unknown, keepGrid: boolean): MatchCentrePlayer[] {
  if (!Array.isArray(rows)) return []
  const players: MatchCentrePlayer[] = []
  for (const row of rows) {
    if (!isRecord(row) || !isRecord(row.player)) continue
    const id = readId(row.player.id)
    const name = readText(row.player.name)
    if (id == null || !name) continue
    players.push({
      id,
      name,
      number: readStatNumber(row.player.number),
      pos: readText(row.player.pos),
      grid: keepGrid ? readText(row.player.grid) : null,
    })
  }
  return players
}

function readLineupSide(raw: APIFootballLineup | null): MatchCentreLineupSide | null {
  if (!raw) return null
  const formation = readText(raw.formation)
  const coach = readText(raw.coach?.name)
  const startXI = readPlayers(raw.startXI, true)
  const subs = readPlayers(raw.substitutes, false)
  if (!formation && !coach && startXI.length === 0 && subs.length === 0) return null
  return { formation, coach, startXI, subs }
}

function lineupsHaveTeamIds(lineups: APIFootballLineup[]): boolean {
  return lineups.some((row) => readId(row.team?.id) != null)
}

function pickLineup(
  lineups: APIFootballLineup[],
  teamId: number,
  indexFallback: number
): APIFootballLineup | null {
  for (const row of lineups) {
    if (readId(row.team?.id) === teamId) return row
  }
  if (!lineupsHaveTeamIds(lineups)) return lineups[indexFallback] ?? null
  return null
}

function readEvents(events: APIFootballEvent[] | undefined): MatchCentreEvent[] {
  if (!Array.isArray(events)) return []
  const trimmed: MatchCentreEvent[] = []
  for (const event of events) {
    const type = canonicalEventType(event?.type)
    if (!type) continue
    trimmed.push({
      minute: readStatNumber(event.time?.elapsed),
      extra: readStatNumber(event.time?.extra),
      teamId: readId(event.team?.id),
      type,
      detail: readText(event.detail),
      playerId: readId(event.player?.id),
      playerName: readText(event.player?.name),
      assistName: readText(event.assist?.name),
    })
  }
  return trimmed
}

function applyStat(side: MatchCentreStatSide, type: string, value: unknown): void {
  const field = STAT_FIELDS[type]
  if (!field) return
  if (field === 'possession') {
    side.possession = readText(value) ?? (readStatNumber(value) != null ? String(readStatNumber(value)) : null)
    return
  }
  side[field] = readStatNumber(value)
}

function readStatSide(raw: APIFootballTeamStatistics | null): MatchCentreStatSide {
  const side = emptyStats()
  if (!raw || !Array.isArray(raw.statistics)) return side
  for (const row of raw.statistics) {
    if (!row?.type) continue
    applyStat(side, row.type, row.value)
  }
  return side
}

function statsAreEmpty(side: MatchCentreStatSide): boolean {
  return Object.values(side).every((value) => value == null)
}

function pickStatistics(
  rows: APIFootballTeamStatistics[],
  teamId: number,
  indexFallback: number
): APIFootballTeamStatistics | null {
  for (const row of rows) {
    if (readId(row.team?.id) === teamId) return row
  }
  const anyTeamId = rows.some((row) => readId(row.team?.id) != null)
  if (!anyTeamId) return rows[indexFallback] ?? null
  return null
}

export function extractMatchCentreLive(full: APIFootballFixture): MatchCentreLive {
  const homeId = full.teams?.home?.id
  const awayId = full.teams?.away?.id
  const lineups = Array.isArray(full.lineups) ? full.lineups : []
  const home = readLineupSide(homeId != null ? pickLineup(lineups, homeId, 0) : null)
  const away = readLineupSide(awayId != null ? pickLineup(lineups, awayId, 1) : null)
  const confirmed = (home?.startXI.length ?? 0) > 0 && (away?.startXI.length ?? 0) > 0

  const statRows = Array.isArray(full.statistics) ? full.statistics : []
  const homeStats = readStatSide(homeId != null ? pickStatistics(statRows, homeId, 0) : null)
  const awayStats = readStatSide(awayId != null ? pickStatistics(statRows, awayId, 1) : null)
  const statistics =
    statsAreEmpty(homeStats) && statsAreEmpty(awayStats)
      ? null
      : { home: homeStats, away: awayStats }

  return {
    events: readEvents(full.events),
    lineups: { confirmed, home, away },
    statistics,
  }
}

export function matchCentreLiveSig(live: MatchCentreLive): string {
  return stableStringify({
    events: live.events,
    lineups: live.lineups,
    statistics: live.statistics,
  })
}

function isAbsence(value: unknown): value is MatchCentreAbsence {
  if (!isRecord(value)) return false
  return (
    typeof value.playerId === 'number' &&
    typeof value.name === 'string' &&
    typeof value.photo === 'string' &&
    (value.type === 'Missing Fixture' || value.type === 'Questionable')
  )
}

function isAbsences(value: unknown): value is MatchCentreRecord['absences'] {
  if (!isRecord(value) || !Array.isArray(value.home) || !Array.isArray(value.away)) return false
  return value.home.every(isAbsence) && value.away.every(isAbsence)
}

function isComparison(value: unknown): value is MatchCentreComparison {
  if (!isRecord(value) || !isRecord(value.h2h)) return false
  const h2h = value.h2h
  return (
    typeof h2h.homeWins === 'number' &&
    typeof h2h.draws === 'number' &&
    typeof h2h.awayWins === 'number'
  )
}

function isFormations(value: unknown): value is MatchCentreFormations {
  if (!isRecord(value)) return false
  const homeOk = value.home == null || typeof value.home === 'string'
  const awayOk = value.away == null || typeof value.away === 'string'
  return homeOk && awayOk
}

export function mergeLiveMatchCentre(existing: unknown, live: MatchCentreLive): MatchCentreRecord {
  const prev = isRecord(existing) ? existing : {}
  const merged: MatchCentreRecord = {
    events: live.events,
    lineups: live.lineups,
    statistics: live.statistics,
    absences: isAbsences(prev.absences) ? prev.absences : { home: [], away: [] },
    comparison: isComparison(prev.comparison) ? prev.comparison : null,
    formations: isFormations(prev.formations) ? prev.formations : null,
  }
  if (prev.absencesCheckedAt != null) merged.absencesCheckedAt = prev.absencesCheckedAt
  if (prev.comparisonCheckedAt != null) merged.comparisonCheckedAt = prev.comparisonCheckedAt
  if (prev.formationsCheckedAt != null) merged.formationsCheckedAt = prev.formationsCheckedAt
  return merged
}

function isStoredEvent(value: unknown): value is MatchCentreEvent {
  if (!isRecord(value)) return false
  return value.type === 'Goal' || value.type === 'Card' || value.type === 'Subst' || value.type === 'Var'
}

function readStoredEvent(value: MatchCentreEvent): MatchCentreEvent {
  return {
    minute: readStatNumber(value.minute),
    extra: readStatNumber(value.extra),
    teamId: readId(value.teamId),
    type: value.type,
    detail: readText(value.detail),
    playerId: readId(value.playerId),
    playerName: readText(value.playerName),
    assistName: readText(value.assistName),
  }
}

function readStoredLineupSide(value: unknown): MatchCentreLineupSide | null {
  if (!isRecord(value)) return null
  const startXI = readPlayers(Array.isArray(value.startXI) ? value.startXI.map((player) => ({ player })) : [], true)
  const subs = readPlayers(Array.isArray(value.subs) ? value.subs.map((player) => ({ player })) : [], false)
  const formation = readText(value.formation)
  const coach = readText(value.coach)
  if (!formation && !coach && startXI.length === 0 && subs.length === 0) return null
  return { formation, coach, startXI, subs }
}

function liveSliceFromStored(existing: unknown): MatchCentreLive {
  if (!isRecord(existing)) return emptyLive()
  const events = Array.isArray(existing.events) ? existing.events.filter(isStoredEvent).map(readStoredEvent) : []
  const lineups = isRecord(existing.lineups) ? existing.lineups : null
  const home = lineups ? readStoredLineupSide(lineups.home) : null
  const away = lineups ? readStoredLineupSide(lineups.away) : null
  const statistics = isRecord(existing.statistics) ? existing.statistics : null
  const homeStats = statistics ? readStoredStats(statistics.home) : emptyStats()
  const awayStats = statistics ? readStoredStats(statistics.away) : emptyStats()
  return {
    events,
    lineups: lineups
      ? { confirmed: lineups.confirmed === true && (home?.startXI.length ?? 0) > 0 && (away?.startXI.length ?? 0) > 0, home, away }
      : emptyLive().lineups,
    statistics:
      statistics && (!statsAreEmpty(homeStats) || !statsAreEmpty(awayStats))
        ? { home: homeStats, away: awayStats }
        : null,
  }
}

function readStoredStats(value: unknown): MatchCentreStatSide {
  const side = emptyStats()
  if (!isRecord(value)) return side
  side.possession = readText(value.possession)
  side.shotsOnGoal = readStatNumber(value.shotsOnGoal)
  side.totalShots = readStatNumber(value.totalShots)
  side.corners = readStatNumber(value.corners)
  side.fouls = readStatNumber(value.fouls)
  side.yellowCards = readStatNumber(value.yellowCards)
  side.redCards = readStatNumber(value.redCards)
  return side
}

export interface LiveFixturePatch {
  fixture?: APIFootballFixture
  matchCentre: MatchCentreRecord
}

/**
 * Write the slim score when status, minute, or goals change.
 * Write matchCentre when that score signature changes or events, lineups, or stats change.
 * The first sight of a fixture doc with no matchCentre always writes the centre.
 */
export function buildLiveFixturePatch(
  existingFixture: APIFootballFixture | undefined,
  existingMatchCentre: unknown,
  updated: APIFootballFixture
): LiveFixturePatch | null {
  const slim = slimApiFootballFixture(updated)
  const live = extractMatchCentreLive(updated)
  const scoreChanged =
    fixtureLiveFieldsSig(slim) !== (existingFixture ? fixtureLiveFieldsSig(existingFixture) : '')
  const centreChanged = matchCentreLiveSig(live) !== matchCentreLiveSig(liveSliceFromStored(existingMatchCentre))
  const hadCentre = isRecord(existingMatchCentre)
  if (!scoreChanged && !centreChanged && hadCentre) return null

  const patch: LiveFixturePatch = {
    matchCentre: mergeLiveMatchCentre(existingMatchCentre, live),
  }
  if (scoreChanged || !existingFixture) patch.fixture = slim
  return patch
}
