import * as admin from 'firebase-admin'
import type { APIFootballFixture } from './api-football-types'
import { API_FOOTBALL_BATCH_SIZE, ApiFootballRateLimitError, apiFootballGet } from './api-football-client'
import {
  extractComparison,
  extractFormationForTeam,
  formationsFromCache,
  lastFormationCacheKey,
  needsPickToolRefresh,
  PICK_ABSENCE_MAX_AGE_MS,
  PICK_COMPARISON_MAX_AGE_MS,
  PICK_FORMATION_MAX_AGE_MS,
  picksAreOpen,
  readLastFixtureId,
  readTimestampMs,
  splitAbsencesByFixture,
} from './match-dossier'

interface FixtureWork {
  ref: admin.firestore.DocumentReference
  fixtureId: number
  homeTeamId: number
  awayTeamId: number
  statusShort: string | null
  absenceCheckedAtMs: number | null
  comparisonCheckedAtMs: number | null
  formationCheckedAtMs: number | null
}

interface TeamCacheEntry {
  formation: string | null
  checkedAtMs: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readFixtureWork(doc: admin.firestore.QueryDocumentSnapshot): FixtureWork | null {
  const data = doc.data()
  const fixtureId = data.fixtureId
  if (typeof fixtureId !== 'number') return null
  const fixture = data.fixture as APIFootballFixture | undefined
  const teams = isRecord(data.teams) ? data.teams : null
  const home = teams && isRecord(teams.home) ? teams.home : null
  const away = teams && isRecord(teams.away) ? teams.away : null
  const homeTeamId = typeof home?.id === 'number' ? home.id : fixture?.teams?.home?.id
  const awayTeamId = typeof away?.id === 'number' ? away.id : fixture?.teams?.away?.id
  if (homeTeamId == null || awayTeamId == null) return null
  const centre = isRecord(data.matchCentre) ? data.matchCentre : null
  return {
    ref: doc.ref,
    fixtureId,
    homeTeamId,
    awayTeamId,
    statusShort: fixture?.fixture?.status?.short ?? null,
    absenceCheckedAtMs: readTimestampMs(centre?.absencesCheckedAt),
    comparisonCheckedAtMs: readTimestampMs(centre?.comparisonCheckedAt),
    formationCheckedAtMs: readTimestampMs(centre?.formationsCheckedAt),
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

async function fetchApi(
  apiKey: string,
  endpoint: string,
  params: Record<string, string | number | undefined>
): Promise<unknown> {
  try {
    return await apiFootballGet(apiKey, endpoint, params)
  } catch (error) {
    if (error instanceof ApiFootballRateLimitError) throw error
    throw error
  }
}

export async function syncMatchDossierForActiveGameweeks(
  db: admin.firestore.Firestore,
  apiKey: string,
  nowMs: number = Date.now()
): Promise<{ fixturesChecked: number; apiCalls: number; updated: number }> {
  const gameweeksSnapshot = await db.collection('gameweeks').where('status', '==', 'active').get()
  let fixturesChecked = 0
  let apiCalls = 0
  let updated = 0

  for (const gameweekDoc of gameweeksSnapshot.docs) {
    const fixturesSnapshot = await gameweekDoc.ref.collection('fixtures').get()
    const gameweek = gameweekDoc.data()
    const lockMs = readTimestampMs(gameweek.lockAt) ?? readTimestampMs(gameweek.deadline)
    const picksOpen = picksAreOpen(lockMs, nowMs, gameweek.forceOpenForTesting === true)
    const fixtures = fixturesSnapshot.docs
      .map((doc) => readFixtureWork(doc))
      .filter((fixture): fixture is FixtureWork => fixture != null)
    fixturesChecked += fixtures.length
    if (!picksOpen) continue

    const absenceTargets = fixtures.filter((fixture) =>
      needsPickToolRefresh(
        picksOpen,
        fixture.statusShort,
        fixture.absenceCheckedAtMs,
        nowMs,
        PICK_ABSENCE_MAX_AGE_MS
      )
    )
    for (const group of chunk(absenceTargets, API_FOOTBALL_BATCH_SIZE)) {
      let payload: unknown
      try {
        payload = await fetchApi(apiKey, '/injuries', {
          ids: group.map((fixture) => fixture.fixtureId).join('-'),
        })
        apiCalls += 1
      } catch (error) {
        if (error instanceof ApiFootballRateLimitError) throw error
        console.error(
          `[refreshMatchDossier] Gameweek ${gameweekDoc.id}: injuries fetch failed`,
          error
        )
        continue
      }
      const grouped = splitAbsencesByFixture(
        payload,
        group.map((fixture) => ({
          fixtureId: fixture.fixtureId,
          homeTeamId: fixture.homeTeamId,
          awayTeamId: fixture.awayTeamId,
        }))
      )
      for (const fixture of group) {
        const absences = grouped.get(fixture.fixtureId) ?? { home: [], away: [] }
        await fixture.ref.update({
          'matchCentre.absences': absences,
          'matchCentre.absencesCheckedAt': admin.firestore.FieldValue.serverTimestamp(),
        })
        updated += 1
      }
    }

    for (const fixture of fixtures) {
      if (
        !needsPickToolRefresh(
          picksOpen,
          fixture.statusShort,
          fixture.comparisonCheckedAtMs,
          nowMs,
          PICK_COMPARISON_MAX_AGE_MS
        )
      ) {
        continue
      }
      let payload: unknown
      try {
        payload = await fetchApi(apiKey, '/predictions', { fixture: fixture.fixtureId })
        apiCalls += 1
      } catch (error) {
        if (error instanceof ApiFootballRateLimitError) throw error
        console.error(
          `[refreshMatchDossier] Gameweek ${gameweekDoc.id} fixture ${fixture.fixtureId}: predictions failed`,
          error
        )
        continue
      }
      const comparison = extractComparison(payload, fixture.homeTeamId, fixture.awayTeamId)
      await fixture.ref.update({
        'matchCentre.comparison': comparison,
        'matchCentre.comparisonCheckedAt': admin.firestore.FieldValue.serverTimestamp(),
      })
      updated += 1
    }

    const metaRef = gameweekDoc.ref.collection('meta').doc('teamSeason')
    const metaSnap = await metaRef.get()
    const storedTeams = isRecord(metaSnap.data()?.teams) ? metaSnap.data()!.teams : {}
    const cache: Record<string, TeamCacheEntry> = {}
    for (const [key, value] of Object.entries(storedTeams)) {
      if (!isRecord(value)) continue
      const checkedAtMs = readTimestampMs(value.checkedAt)
      if (checkedAtMs == null) continue
      cache[key] = {
        formation: typeof value.formation === 'string' ? value.formation : null,
        checkedAtMs,
      }
    }

    const teamsToFetch = new Map<string, number>()
    for (const fixture of fixtures) {
      if (!needsPickToolRefresh(picksOpen, fixture.statusShort, null, nowMs, PICK_FORMATION_MAX_AGE_MS)) {
        continue
      }
      for (const teamId of [fixture.homeTeamId, fixture.awayTeamId]) {
        const key = lastFormationCacheKey(teamId)
        const cached = cache[key]
        if (
          cached &&
          !needsPickToolRefresh(picksOpen, fixture.statusShort, cached.checkedAtMs, nowMs, PICK_FORMATION_MAX_AGE_MS)
        ) {
          continue
        }
        teamsToFetch.set(key, teamId)
      }
    }

    const lastFixtureByTeam = new Map<number, number>()
    const discovered = new Set<number>()
    for (const teamId of teamsToFetch.values()) {
      let payload: unknown
      try {
        payload = await fetchApi(apiKey, '/fixtures', {
          team: teamId,
          last: 1,
          status: 'FT-AET-PEN',
        })
        apiCalls += 1
      } catch (error) {
        if (error instanceof ApiFootballRateLimitError) throw error
        console.error(`[refreshMatchDossier] Gameweek ${gameweekDoc.id} team ${teamId}: last fixture failed`, error)
        continue
      }
      discovered.add(teamId)
      const lastFixtureId = readLastFixtureId(payload)
      if (lastFixtureId != null) lastFixtureByTeam.set(teamId, lastFixtureId)
    }

    const lineupPayloads: unknown[] = []
    let lineupsOk = true
    for (const group of chunk([...new Set(lastFixtureByTeam.values())], API_FOOTBALL_BATCH_SIZE)) {
      let payload: unknown
      try {
        payload = await fetchApi(apiKey, '/fixtures', { ids: group.join('-') })
        apiCalls += 1
      } catch (error) {
        if (error instanceof ApiFootballRateLimitError) throw error
        lineupsOk = false
        console.error(`[refreshMatchDossier] Gameweek ${gameweekDoc.id}: last lineups failed`, error)
        continue
      }
      lineupPayloads.push(payload)
    }

    let cacheChanged = false
    for (const [key, teamId] of teamsToFetch) {
      if (!discovered.has(teamId)) continue
      if (!lastFixtureByTeam.has(teamId)) {
        cache[key] = { formation: null, checkedAtMs: nowMs }
        cacheChanged = true
        continue
      }
      if (!lineupsOk) continue
      let formation: string | null = null
      for (const payload of lineupPayloads) {
        formation = extractFormationForTeam(payload, teamId)
        if (formation) break
      }
      cache[key] = { formation, checkedAtMs: nowMs }
      cacheChanged = true
    }

    if (cacheChanged) {
      const teams: Record<string, { formation: string | null; checkedAt: admin.firestore.Timestamp }> = {}
      for (const [key, entry] of Object.entries(cache)) {
        teams[key] = {
          formation: entry.formation,
          checkedAt: admin.firestore.Timestamp.fromMillis(entry.checkedAtMs),
        }
      }
      await metaRef.set({ teams }, { merge: true })
    }

    const cacheFormations = Object.fromEntries(
      Object.entries(cache).map(([key, entry]) => [key, { formation: entry.formation }])
    )
    for (const fixture of fixtures) {
      if (
        !needsPickToolRefresh(
          picksOpen,
          fixture.statusShort,
          fixture.formationCheckedAtMs,
          nowMs,
          PICK_FORMATION_MAX_AGE_MS
        )
      ) {
        continue
      }
      const formations = formationsFromCache(
        cacheFormations,
        lastFormationCacheKey(fixture.homeTeamId),
        lastFormationCacheKey(fixture.awayTeamId)
      )
      if (!formations) continue
      await fixture.ref.update({
        'matchCentre.formations': formations,
        'matchCentre.formationsCheckedAt': admin.firestore.FieldValue.serverTimestamp(),
      })
      updated += 1
    }
  }

  return { fixturesChecked, apiCalls, updated }
}
