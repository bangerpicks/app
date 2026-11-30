/**
 * Admin Firestore operations for gameweek management and caching
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteField,
  deleteDoc,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  QueryConstraint,
} from 'firebase/firestore'
import { db } from './firebase'
import { APIFootballFixture, getStandings } from './api-football'
import {
  withTimeout,
  readWithTimeoutAndRetry,
  FIRESTORE_READ_TIMEOUT_MS,
  FIRESTORE_FIXTURES_READ_TIMEOUT_MS,
} from './firestore-utils'
import {
  getQuerySnapshotServerPreferring,
  markServedFromCacheRef,
  type LoadBudget,
} from './firestore-server-read'
import type { HostPremiumSettings } from '@/types/entitlements'

export type { LoadBudget } from './firestore-server-read'

export type DashboardFirestoreReadOptions = {
  serverPreferring?: boolean
  budget?: LoadBudget
  /** Set to true when any server-preferring read uses non-empty cache fallback */
  servedFromCacheRef?: { current: boolean }
  /** Use persistent cache for first paint, then refresh from server */
  staleWhileRevalidate?: boolean
  /** Override server-preferring retry count (0 = single attempt for cold first paint) */
  maxRetries?: number
}
import { isFlagshipGameweek } from './gameweek-constants'
import { getActiveSeason } from './seasons'
import { shouldAppendGameweekToSeason } from './season-standings.mjs'
import { competitionIdForGameweek, DEFAULT_FLAGSHIP_ID } from './competition-catalog.mjs'
import type { GameweekFixtureEditorial } from '@/types/admin'
import type { MarketOddsSnapshot, MatchCentre } from '@/types/dashboard'

/**
 * Generate cache key for fixture search
 * Simple hash function for browser compatibility
 */
function generateCacheKey(from: string, to: string, league?: number): string {
  const key = `${from}-${to}-${league || 'all'}`
  // Simple hash function
  let hash = 0
  for (let i = 0; i < key.length; i++) {
    const char = key.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(36)
}

/**
 * Get cached fixture search results
 * 
 * @param from - Start date (YYYY-MM-DD)
 * @param to - End date (YYYY-MM-DD)
 * @param league - Optional league ID
 * @returns Cached fixtures or null if not found
 */
export async function getCachedFixtureSearch(
  from: string,
  to: string,
  league?: number
): Promise<APIFootballFixture[] | null> {
  try {
    const cacheKey = generateCacheKey(from, to, league)
    
    const cacheDoc = await withTimeout(
      getDoc(doc(db, 'fixture_searches', cacheKey)),
      10000,
      'Failed to load cached fixture search - request timed out'
    )
    
    if (cacheDoc.exists()) {
      const data = cacheDoc.data()
      
      // Check if cache is still valid (24 hours)
      const cachedAt = data.cachedAt?.toMillis() || 0
      const now = Date.now()
      const cacheAge = now - cachedAt
      const cacheExpiry = 24 * 60 * 60 * 1000 // 24 hours
      
      if (cacheAge < cacheExpiry) {
        return data.fixtures || null
      }
    }
    
    return null
  } catch (error) {
    console.error('[admin] Error getting cached fixture search:', error)
    return null
  }
}

/**
 * Save fixture search results to cache
 * 
 * @param from - Start date (YYYY-MM-DD)
 * @param to - End date (YYYY-MM-DD)
 * @param league - Optional league ID
 * @param fixtures - Fixtures to cache
 */
export async function saveCachedFixtureSearch(
  from: string,
  to: string,
  league: number | undefined,
  fixtures: APIFootballFixture[]
): Promise<void> {
  try {
    const cacheKey = generateCacheKey(from, to, league)
    
    await setDoc(doc(db, 'fixture_searches', cacheKey), {
      from,
      to,
      league: league || null,
      fixtures,
      cachedAt: Timestamp.now(),
    })
  } catch (error) {
    console.error('[admin] Error saving cached fixture search:', error)
    // Don't throw - caching is not critical
  }
}

/**
 * Standings data for a league
 */
export interface LeagueStandings {
  team: { id: number; name: string; logo: string }
  rank: number
  points: number
  goalsDiff: number
  form: string // e.g., "WWDLW"
}

/**
 * Admin gameweek data structure
 */
export interface AdminGameweekData {
  gameweekId: string
  name: string
  description?: string
  startDate: Timestamp
  endDate: Timestamp
  deadline: Timestamp
  status: 'draft' | 'active' | 'completed' | 'archived'
  fixtureIds: number[]
  createdBy: string
  createdAt: Timestamp
  updatedAt: Timestamp
  forceOpenForTesting?: boolean
  playerCount?: number
  standings?: {
    [leagueId: string]: LeagueStandings[]
  }
  standingsFetchedAt?: Timestamp
  type?: 'banger-week' | 'league' | 'cup' | 'flagship'
  weekNumber?: number
  openAt?: Timestamp
  lockAt?: Timestamp
  endAt?: Timestamp
  podiumAwardedAt?: Timestamp
  seasonId?: string
  competitionId?: string
}

/**
 * Gameweek fixture subcollection data
 */
export interface GameweekFixtureData {
  fixtureId: number
  fixture: APIFootballFixture
  teams: {
    home: {
      id: number
      name: string
      logo: string
    }
    away: {
      id: number
      name: string
      logo: string
    }
  }
  league: {
    id: number
    name: string
    country: string
    logo: string
  }
  addedBy: string
  addedAt: Timestamp
  whyItMatters?: string
  whyItMatters_esMX?: string
  officialPick?: 'H' | 'D' | 'A'
  officialConfidence?: 'Strong' | 'Lean' | 'Toss-up'
  marketOdds?: MarketOddsSnapshot & {
    fetchedAt?: Timestamp
  }
  matchCentre?: MatchCentre
}

function pickFixtureEditorial(data: Record<string, unknown>): GameweekFixtureEditorial {
  const editorial: GameweekFixtureEditorial = {}
  if (typeof data.whyItMatters === 'string' && data.whyItMatters.trim()) {
    editorial.whyItMatters = data.whyItMatters
  }
  if (typeof data.whyItMatters_esMX === 'string' && data.whyItMatters_esMX.trim()) {
    editorial.whyItMatters_esMX = data.whyItMatters_esMX
  }
  if (data.officialPick === 'H' || data.officialPick === 'D' || data.officialPick === 'A') {
    editorial.officialPick = data.officialPick
  }
  if (
    data.officialConfidence === 'Strong' ||
    data.officialConfidence === 'Lean' ||
    data.officialConfidence === 'Toss-up'
  ) {
    editorial.officialConfidence = data.officialConfidence
  }
  return editorial
}

function editorialFieldsForWrite(
  editorial: GameweekFixtureEditorial | undefined
): Partial<GameweekFixtureEditorial> {
  if (!editorial) return {}
  const out: Partial<GameweekFixtureEditorial> = {}
  const why = editorial.whyItMatters?.trim()
  if (why) out.whyItMatters = why
  const whyEs = editorial.whyItMatters_esMX?.trim()
  if (whyEs) out.whyItMatters_esMX = whyEs
  if (editorial.officialPick) out.officialPick = editorial.officialPick
  if (editorial.officialConfidence) out.officialConfidence = editorial.officialConfidence
  return out
}

/**
 * Input data for creating a gameweek
 */
export interface CreateGameweekData {
  name: string
  description?: string
  startDate: Date
  endDate: Date
  deadline: Date
  status: 'draft' | 'active' | 'completed' | 'archived'
  fixtureIds: number[]
  createdBy: string
  forceOpenForTesting?: boolean
  type?: 'banger-week' | 'league' | 'cup' | 'flagship'
  weekNumber?: number
  openAt?: Date
  lockAt?: Date
  endAt?: Date
  competitionId?: string
}

/**
 * When one flagship gameweek goes active, archive any other active flagship weeks.
 */
export async function archiveOtherActiveFlagshipGameweeks(
  keepGameweekId: string
): Promise<void> {
  const q = query(collection(db, 'gameweeks'), where('status', '==', 'active'))
  const snapshot = await withTimeout(
    getDocs(q),
    10000,
    'Failed to load active gameweeks - request timed out'
  )

  const batch = writeBatch(db)
  let pending = 0

  snapshot.docs.forEach((gameweekDoc) => {
    if (gameweekDoc.id === keepGameweekId) {
      return
    }
    const data = gameweekDoc.data()
    if (!isFlagshipGameweek(data)) {
      return
    }
    batch.update(gameweekDoc.ref, {
      status: 'archived',
      updatedAt: Timestamp.now(),
    })
    pending++
  })

  if (pending > 0) {
    await batch.commit()
  }
}

/**
 * Create a new gameweek
 * 
 * @param data - Gameweek data
 * @returns Gameweek ID
 */
export async function createGameweek(data: CreateGameweekData): Promise<string> {
  try {
    // Validate
    if (!data.name || data.name.trim() === '') {
      throw new Error('Gameweek name is required')
    }
    if (data.fixtureIds.length === 0 || data.fixtureIds.length > 10) {
      throw new Error('Gameweek must have between 1 and 10 fixtures')
    }

    // Generate gameweek ID
    const gameweekId = `gw-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    
    const now = Timestamp.now()
    let seasonId: string | undefined
    if (isFlagshipGameweek(data)) {
      const activeSeason = await getActiveSeason()
      if (activeSeason && shouldAppendGameweekToSeason(activeSeason, gameweekId)) {
        seasonId = activeSeason.seasonId
      }
    }

    const gameweekData: AdminGameweekData = {
      gameweekId,
      name: data.name.trim(),
      description: data.description?.trim() || '',
      startDate: Timestamp.fromDate(data.startDate),
      endDate: Timestamp.fromDate(data.endDate),
      deadline: Timestamp.fromDate(data.deadline),
      status: data.status,
      fixtureIds: data.fixtureIds,
      createdBy: data.createdBy,
      createdAt: now,
      updatedAt: now,
      playerCount: 0,
      ...(data.forceOpenForTesting !== undefined && { forceOpenForTesting: data.forceOpenForTesting }),
      ...(data.type !== undefined && { type: data.type }),
      ...(data.weekNumber !== undefined && { weekNumber: data.weekNumber }),
      ...(data.openAt !== undefined && { openAt: Timestamp.fromDate(data.openAt) }),
      ...(data.lockAt !== undefined && {
        lockAt: Timestamp.fromDate(data.lockAt),
      }),
      ...(data.endAt !== undefined && { endAt: Timestamp.fromDate(data.endAt) }),
      ...(seasonId !== undefined && { seasonId }),
      competitionId:
        data.competitionId?.trim() ||
        (isFlagshipGameweek(data) ? DEFAULT_FLAGSHIP_ID : undefined),
    }

    if (data.lockAt) {
      gameweekData.deadline = Timestamp.fromDate(data.lockAt)
      gameweekData.lockAt = Timestamp.fromDate(data.lockAt)
    }

    if (data.status === 'active' && isFlagshipGameweek(data)) {
      await archiveOtherActiveFlagshipGameweeks(gameweekId)
    }

    await setDoc(doc(db, 'gameweeks', gameweekId), gameweekData)

    if (data.status === 'active' && gameweekData.competitionId) {
      const compRef = doc(db, 'competitions', gameweekData.competitionId)
      const compSnap = await getDoc(compRef)
      if (compSnap.exists()) {
        await updateDoc(compRef, {
          activeGameweekId: gameweekId,
          updatedAt: Timestamp.now(),
        })
      }
    }

    return gameweekId
  } catch (error) {
    console.error('Error creating gameweek:', error)
    throw error
  }
}

/**
 * Update an existing gameweek
 * 
 * @param gameweekId - Gameweek ID
 * @param updates - Partial gameweek data to update
 */
export async function updateGameweek(
  gameweekId: string,
  updates: Partial<Omit<CreateGameweekData, 'createdBy'>> & { fixtureIds?: number[] }
): Promise<void> {
  try {
    const gameweekRef = doc(db, 'gameweeks', gameweekId)
    const gameweekDoc = await withTimeout(
      getDoc(gameweekRef),
      10000,
      'Failed to load gameweek - request timed out'
    )
    
    if (!gameweekDoc.exists()) {
      throw new Error('Gameweek not found')
    }

    const updateData: any = {
      updatedAt: Timestamp.now(),
    }

    if (updates.name !== undefined) {
      if (!updates.name || updates.name.trim() === '') {
        throw new Error('Gameweek name is required')
      }
      updateData.name = updates.name.trim()
    }

    if (updates.description !== undefined) {
      updateData.description = updates.description?.trim() || ''
    }

    if (updates.startDate !== undefined) {
      updateData.startDate = Timestamp.fromDate(updates.startDate)
    }

    if (updates.endDate !== undefined) {
      updateData.endDate = Timestamp.fromDate(updates.endDate)
    }

    if (updates.deadline !== undefined) {
      updateData.deadline = Timestamp.fromDate(updates.deadline)
      if (updates.lockAt === undefined) {
        updateData.lockAt = Timestamp.fromDate(updates.deadline)
      }
    }

    if (updates.status !== undefined) {
      updateData.status = updates.status
    }

    if (updates.fixtureIds !== undefined) {
      if (updates.fixtureIds.length === 0 || updates.fixtureIds.length > 10) {
        throw new Error('Gameweek must have between 1 and 10 fixtures')
      }
      updateData.fixtureIds = updates.fixtureIds
    }

    if (updates.forceOpenForTesting !== undefined) {
      updateData.forceOpenForTesting = updates.forceOpenForTesting
    }

    if (updates.type !== undefined) {
      updateData.type = updates.type
    }
    if (updates.weekNumber !== undefined) {
      updateData.weekNumber = updates.weekNumber
    }
    if (updates.openAt !== undefined) {
      updateData.openAt = Timestamp.fromDate(updates.openAt)
    }
    if (updates.lockAt !== undefined) {
      updateData.lockAt = Timestamp.fromDate(updates.lockAt)
      updateData.deadline = Timestamp.fromDate(updates.lockAt)
    }
    if (updates.endAt !== undefined) {
      updateData.endAt = Timestamp.fromDate(updates.endAt)
    }

    if (updates.competitionId !== undefined) {
      updateData.competitionId = updates.competitionId.trim()
    }

    const gwType = updates.type ?? gameweekDoc.data().type

    if (updates.status === 'active' && isFlagshipGameweek({ type: gwType })) {
      await archiveOtherActiveFlagshipGameweeks(gameweekId)
    }

    await updateDoc(gameweekRef, updateData)

    const nextStatus = updates.status ?? gameweekDoc.data().status
    if (nextStatus === 'active') {
      const prior = gameweekDoc.data()
      const competitionId =
        (updateData.competitionId as string | undefined) ??
        (prior.competitionId as string | undefined) ??
        competitionIdForGameweek({
          competitionId: prior.competitionId,
          type: gwType,
          gameweekId,
        })
      if (competitionId) {
        const compRef = doc(db, 'competitions', competitionId)
        const compSnap = await getDoc(compRef)
        if (compSnap.exists()) {
          await updateDoc(compRef, {
            activeGameweekId: gameweekId,
            updatedAt: Timestamp.now(),
          })
        }
      }
    }
  } catch (error) {
    console.error('Error updating gameweek:', error)
    throw error
  }
}

/**
 * Delete a gameweek and its fixtures subcollection
 * 
 * @param gameweekId - Gameweek ID
 */
export async function deleteGameweek(gameweekId: string): Promise<void> {
  try {
    const batch = writeBatch(db)
    
    // Delete all fixtures in subcollection
    const fixturesRef = collection(db, 'gameweeks', gameweekId, 'fixtures')
    const fixturesSnapshot = await withTimeout(
      getDocs(fixturesRef),
      10000,
      'Failed to load fixtures for deletion - request timed out'
    )
    
    fixturesSnapshot.forEach((fixtureDoc) => {
      batch.delete(fixtureDoc.ref)
    })
    
    // Delete gameweek document
    batch.delete(doc(db, 'gameweeks', gameweekId))
    
    await batch.commit()
  } catch (error) {
    console.error('Error deleting gameweek:', error)
    throw error
  }
}

/**
 * Get all gameweeks with optional filters
 * 
 * @param filters - Optional filters
 * @returns Array of gameweeks
 */
export async function getAllGameweeks(
  filters?: {
    status?: 'draft' | 'active' | 'completed' | 'archived'
    sortBy?: 'date' | 'name'
    sortOrder?: 'asc' | 'desc'
    maxResults?: number
    // Admin lists pass true. Everyone else must exclude drafts: an unfiltered
    // query fails rules once any draft exists.
    includeDrafts?: boolean
  },
  readOptions?: DashboardFirestoreReadOptions
): Promise<AdminGameweekData[]> {
  try {
    const constraints: QueryConstraint[] = []
    
    if (filters?.status) {
      constraints.push(where('status', '==', filters.status))
    } else if (!filters?.includeDrafts) {
      constraints.push(where('status', 'in', ['active', 'completed', 'archived']))
    }
    
    if (filters?.sortBy === 'date') {
      constraints.push(orderBy('startDate', filters.sortOrder || 'desc'))
    } else if (filters?.sortBy === 'name') {
      constraints.push(orderBy('name', filters.sortOrder || 'asc'))
    } else {
      // Default: sort by date descending
      constraints.push(orderBy('startDate', 'desc'))
    }

    if (filters?.maxResults != null && filters.maxResults > 0) {
      constraints.push(limit(filters.maxResults))
    }
    
    const q = query(collection(db, 'gameweeks'), ...constraints)
    const timeoutMessage = 'Failed to load gameweeks - request timed out'
    let snapshot
    if (readOptions?.serverPreferring && readOptions.budget) {
      const result = await getQuerySnapshotServerPreferring(q, {
        budget: readOptions.budget,
        timeoutMessage,
        staleWhileRevalidate: readOptions.staleWhileRevalidate,
        maxRetries: readOptions.maxRetries,
      })
      markServedFromCacheRef(readOptions.servedFromCacheRef, result)
      snapshot = result.data
    } else {
      snapshot = await readWithTimeoutAndRetry(() => getDocs(q), {
        timeoutMs: FIRESTORE_READ_TIMEOUT_MS,
        timeoutMessage,
      })
    }
    
    return snapshot.docs.map((doc) => ({
      ...doc.data(),
      gameweekId: doc.id,
    })) as AdminGameweekData[]
  } catch (error) {
    console.error('Error getting gameweeks:', error)
    throw error
  }
}

/**
 * Get a single gameweek by ID
 * 
 * @param gameweekId - Gameweek ID
 * @returns Gameweek data or null if not found
 */
export async function getGameweekById(
  gameweekId: string
): Promise<AdminGameweekData | null> {
  try {
    const gameweekDoc = await withTimeout(
      getDoc(doc(db, 'gameweeks', gameweekId)),
      10000,
      'Failed to load gameweek - request timed out'
    )
    
    if (!gameweekDoc.exists()) {
      return null
    }
    
    return {
      ...gameweekDoc.data(),
      gameweekId: gameweekDoc.id,
    } as AdminGameweekData
  } catch (error) {
    console.error('Error getting gameweek:', error)
    throw error
  }
}

/**
 * Get the active gameweek (status: 'active')
 * 
 * @returns Active gameweek data or null if none found
 */
export async function getActiveGameweek(): Promise<AdminGameweekData | null> {
  try {
    const q = query(
      collection(db, 'gameweeks'),
      where('status', '==', 'active'),
      orderBy('startDate', 'desc')
    )
    const snapshot = await withTimeout(
      getDocs(q),
      10000,
      'Failed to load gameweek data - request timed out'
    )
    
    const flagshipActive = snapshot.docs.find((d) => isFlagshipGameweek(d.data()))
    if (!flagshipActive) {
      return null
    }

    const data = flagshipActive.data()

    return {
      ...data,
      gameweekId: flagshipActive.id,
    } as AdminGameweekData
  } catch (error) {
    console.error('Error getting active gameweek:', error)
    throw error
  }
}

/**
 * Force open the active gameweek for testing (allows predictions even during live matches)
 * 
 * @param forceOpen - Whether to force open (true) or restore normal deadline logic (false)
 */
export async function forceOpenActiveGameweek(forceOpen: boolean): Promise<void> {
  try {
    const activeGameweek = await getActiveGameweek()
    if (!activeGameweek) {
      throw new Error('No active gameweek found')
    }
    
    await updateGameweek(activeGameweek.gameweekId, {
      forceOpenForTesting: forceOpen,
    })
  } catch (error) {
    console.error('Error forcing open active gameweek:', error)
    throw error
  }
}

/**
 * Calculate season year from date (season starts in August)
 * 
 * @param date - Date to calculate season for
 * @returns Season year (e.g., 2024 for 2024-2025 season)
 */
function calculateSeason(date: Date): number {
  const year = date.getFullYear()
  const month = date.getMonth() + 1 // 1-12
  // If date is Jan-Jul, we're in second half of season (use previous year)
  // If date is Aug-Dec, we're in first half of season (use current year)
  return month >= 8 ? year : year - 1
}

/**
 * Fetch and store standings for all unique leagues in fixtures
 * 
 * @param gameweekId - Gameweek ID
 * @param fixtures - Array of fixtures to extract leagues from
 */
export async function fetchAndStoreStandings(
  gameweekId: string,
  fixtures: APIFootballFixture[]
): Promise<void> {
  try {
    // Extract unique leagues from fixtures
    const leaguesMap = new Map<number, { leagueId: number; date: Date }>()
    fixtures.forEach((fixture) => {
      const leagueId = fixture.league.id
      const fixtureDate = new Date(fixture.fixture.date)
      if (!leaguesMap.has(leagueId)) {
        leaguesMap.set(leagueId, { leagueId, date: fixtureDate })
      }
    })

    if (leaguesMap.size === 0) {
      return
    }

    // Fetch standings for each unique league
    const standingsData: { [leagueId: string]: LeagueStandings[] } = {}
    const errors: string[] = []

    await Promise.all(
      Array.from(leaguesMap.values()).map(async ({ leagueId, date }) => {
        try {
          const season = calculateSeason(date)
          
          const standings = await getStandings(leagueId, season)
          if (standings.length > 0) {
            standingsData[leagueId.toString()] = standings
          }
        } catch (err: any) {
          const errorMsg = `Error fetching standings for league ${leagueId}: ${err.message || 'Unknown error'}`
          errors.push(errorMsg)
          // Continue with other leagues even if one fails
        }
      })
    )

    const fetchedAt = Timestamp.now()
    const metaRef = doc(db, 'gameweeks', gameweekId, 'meta', 'standings')
    await setDoc(metaRef, {
      standings: standingsData,
      standingsFetchedAt: fetchedAt,
    })
    const gameweekRef = doc(db, 'gameweeks', gameweekId)
    await updateDoc(gameweekRef, {
      standings: deleteField(),
      standingsFetchedAt: deleteField(),
      updatedAt: Timestamp.now(),
    })
  } catch (error) {
    console.error('[admin] Error fetching and storing standings:', error)
    // Don't throw - standings are optional, gameweek save should still succeed
  }
}

/**
 * Save fixtures to gameweek subcollection
 * 
 * @param gameweekId - Gameweek ID
 * @param fixtures - Array of fixtures to save
 */
export async function saveGameweekFixtures(
  gameweekId: string,
  fixtures: APIFootballFixture[],
  addedBy: string,
  editorialByFixtureId?: Record<number, GameweekFixtureEditorial>
): Promise<void> {
  try {
    // Get existing fixtures to find ones that need to be deleted
    const fixturesRef = collection(db, 'gameweeks', gameweekId, 'fixtures')
    const existingSnapshot = await withTimeout(
      getDocs(fixturesRef),
      10000,
      'Failed to load existing fixtures - request timed out'
    )
    
    // Create a Set of new fixture IDs for quick lookup
    const newFixtureIds = new Set(fixtures.map((f) => f.fixture.id))
    
    // Prepare batch for all operations
    const batch = writeBatch(db)
    const now = Timestamp.now()
    
    const existingEditorial = new Map<number, GameweekFixtureEditorial>()
    existingSnapshot.forEach((docSnapshot) => {
      const fixtureData = docSnapshot.data()
      const fixtureId = fixtureData.fixtureId
      const editorial = pickFixtureEditorial(fixtureData)
      if (Object.keys(editorial).length > 0) {
        existingEditorial.set(fixtureId, editorial)
      }

      if (!newFixtureIds.has(fixtureId)) {
        batch.delete(docSnapshot.ref)
      }
    })

    fixtures.forEach((fixture) => {
      const fixtureId = fixture.fixture.id
      const mergedEditorial =
        editorialByFixtureId?.[fixtureId] ?? existingEditorial.get(fixtureId)
      const fixtureData: GameweekFixtureData = {
        fixtureId: fixture.fixture.id,
        fixture,
        teams: {
          home: {
            id: fixture.teams.home.id,
            name: fixture.teams.home.name,
            logo: fixture.teams.home.logo,
          },
          away: {
            id: fixture.teams.away.id,
            name: fixture.teams.away.name,
            logo: fixture.teams.away.logo,
          },
        },
        league: {
          id: fixture.league.id,
          name: fixture.league.name,
          country: fixture.league.country,
          logo: fixture.league.logo,
        },
        addedBy,
        addedAt: now,
        ...editorialFieldsForWrite(mergedEditorial),
      }

      const fixtureRef = doc(
        db,
        'gameweeks',
        gameweekId,
        'fixtures',
        fixture.fixture.id.toString()
      )
      batch.set(fixtureRef, fixtureData)
    })
    
    await batch.commit()
    
    // Fetch and store standings for all unique leagues in fixtures
    // This is done after fixtures are saved, and errors are handled gracefully
    await fetchAndStoreStandings(gameweekId, fixtures)
  } catch (error) {
    console.error('Error saving gameweek fixtures:', error)
    throw error
  }
}

/**
 * Get fixtures for a gameweek
 * 
 * @param gameweekId - Gameweek ID
 * @returns Array of fixture data
 */
export async function getGameweekFixtures(
  gameweekId: string,
  readOptions?: DashboardFirestoreReadOptions
): Promise<GameweekFixtureData[]> {
  try {
    const fixturesRef = collection(db, 'gameweeks', gameweekId, 'fixtures')
    const timeoutMessage = 'Failed to load gameweek fixtures - request timed out'
    let snapshot
    if (readOptions?.serverPreferring && readOptions.budget) {
      const result = await getQuerySnapshotServerPreferring(fixturesRef, {
        budget: readOptions.budget,
        timeoutMessage,
        staleWhileRevalidate: readOptions.staleWhileRevalidate,
        maxRetries: readOptions.maxRetries,
      })
      markServedFromCacheRef(readOptions.servedFromCacheRef, result)
      snapshot = result.data
    } else {
      snapshot = await readWithTimeoutAndRetry(() => getDocs(fixturesRef), {
        timeoutMs: FIRESTORE_FIXTURES_READ_TIMEOUT_MS,
        timeoutMessage,
      })
    }
    
    return snapshot.docs.map((doc) => doc.data() as GameweekFixtureData)
  } catch (error) {
    console.error('Error getting gameweek fixtures:', error)
    throw error
  }
}

/**
 * App settings interface
 */
export interface AppSettings {
  adminUids?: string[]
  appName?: string
  maintenanceMode?: boolean
  allowRegistrations?: boolean
  shopEnabled?: boolean
  minRedemptionPoints?: number
  defaultFixturesPerWeek?: number
  gameweekDeadlineOffsetMinutes?: number // Minutes before first kickoff (default: 0)
  hostPremium?: HostPremiumSettings
  updatedAt?: Timestamp
}

/**
 * Get app settings
 * 
 * @returns App settings or null if not found
 */
export async function getAppSettings(): Promise<AppSettings | null> {
  try {
    const settingsDoc = await withTimeout(
      getDoc(doc(db, 'settings', 'app')),
      10000,
      'Failed to load app settings - request timed out'
    )
    
    if (!settingsDoc.exists()) {
      return null
    }
    
    return settingsDoc.data() as AppSettings
  } catch (error) {
    console.error('Error getting app settings:', error)
    throw error
  }
}

/**
 * Update app settings
 * 
 * @param updates - Partial settings to update
 */
export async function updateAppSettings(
  updates: Partial<Omit<AppSettings, 'updatedAt'>>
): Promise<void> {
  try {
    const settingsRef = doc(db, 'settings', 'app')
    const updateData: any = {
      ...updates,
      updatedAt: Timestamp.now(),
    }
    
    // Use setDoc with merge: true to handle both create and update cases
    await setDoc(settingsRef, updateData, { merge: true })
  } catch (error) {
    console.error('Error updating app settings:', error)
    throw error
  }
}