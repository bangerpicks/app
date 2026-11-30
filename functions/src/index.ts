import * as functions from 'firebase-functions'
import { defineSecret } from 'firebase-functions/params'
import * as admin from 'firebase-admin'
import {
  fetchFixturesByIdsBatched,
  ApiFootballRateLimitError,
  resetApiFootballRateLimitWarning,
  logApiFootballRateLimitWarning,
} from './api-football-client'
import type { APIFootballFixture } from './api-football-types'
import { determineMatchWinner, getRegulationScore } from './match-result'
import { buildLiveFixturePatch } from './slim-fixture'
import {
  extractFixturePollContext,
  fixtureNeedsLiveApiPoll,
  fixtureNeedsScoringApiPoll,
} from './fixture-window'
import { isUserAdmin } from './admin-auth'
import { adminGetStandings, adminSearchFixtures, adminSearchPlayers } from './admin-api-football-handlers'
import {
  isFlagshipGameweek,
  shouldAwardPodiumBonuses,
  shouldEnforceSingleActiveFlagshipOnWrite,
} from './gameweek-utils'
import {
  applyPodiumAwardInTransaction,
  buildWeeklyPointsByUid,
  rankPodiumFromWeeklyPoints,
} from './gameweek-podium'
import { syncPreMatchOddsForActiveGameweeks } from './prematch-odds-sync'
import { syncMatchDossierForActiveGameweeks } from './match-dossier-sync'
import {
  assignGameweekToActiveSeason,
  refreshStandingsAfterGameweekActivity,
  refreshStaleActiveWeeklyStandings,
} from './standings-update'
import { saveGameweekPicksHandler } from './save-gameweek-picks'
import { rebuildHomePlayCatalog } from './home-catalog'
import { provisionDefaultLeaguesForUser } from './provision-default-leagues'
import { leaveLeagueHandler } from './leave-league'
import { finalizePendingLeavesForGameweek } from './leave-league-finalize'
import { claimHostPremiumHandler } from './host-premium'
import {
  hostArchiveCompetitionHandler,
  hostCreateCompetitionHandler,
  hostListMyCompetitionsHandler,
  hostUpdateCompetitionHandler,
} from './host-competitions'
import {
  hostListGameweeksHandler,
  hostPublishGameweekHandler,
  hostSaveGameweekHandler,
} from './host-gameweeks'
import { hostSearchFixturesHandler } from './host-fixture-search'

admin.initializeApp()

const apiFootballKey = defineSecret('API_FOOTBALL_KEY')

const scheduledOpts = { secrets: [apiFootballKey] }

/**
 * Resolve API-Football key: Secret Manager in production, env for emulator/local.
 */
function resolveApiFootballKey(): string {
  try {
    const secretValue = apiFootballKey.value()
    if (secretValue) {
      return secretValue
    }
  } catch {
    // Secret not available (e.g. local shell without binding)
  }

  const envKey = process.env.API_FOOTBALL_KEY
  if (envKey) {
    return envKey
  }

  const legacyConfigKey = functions.config().api_football?.key
  if (legacyConfigKey) {
    return legacyConfigKey
  }

  throw new Error(
    'API_FOOTBALL_KEY not configured. Run: firebase functions:secrets:set API_FOOTBALL_KEY, then redeploy functions.'
  )
}

async function fixtureHasUnawardedPredictions(db: admin.firestore.Firestore, fixtureId: number): Promise<boolean> {
  const predictionsSnapshot = await db
    .collection('predictions')
    .doc(String(fixtureId))
    .collection('entries')
    .limit(50)
    .get()

  if (predictionsSnapshot.empty) {
    return false
  }

  for (const doc of predictionsSnapshot.docs) {
    const data = doc.data()
    if (data.awarded !== true && data.pick && (data.pick === 'H' || data.pick === 'D' || data.pick === 'A')) {
      return true
    }
  }

  if (predictionsSnapshot.size >= 50) {
    const unawarded = await db
      .collection('predictions')
      .doc(String(fixtureId))
      .collection('entries')
      .where('awarded', '==', false)
      .limit(1)
      .get()
    return !unawarded.empty
  }

  return false
}

/**
 * Update live fixtures for all active gameweeks (every minute since v1.2.11; was 2 min).
 * API-Football: 1 call per active gameweek with a fixture in its live window per run
 * (ids= batches of 20), so roughly 2x the previous live-window calls; well under Pro 7,500/day.
 */
export const updateLiveFixtures = functions
  .runWith(scheduledOpts)
  .pubsub.schedule('every 1 minutes')
  .onRun(async () => {
    resetApiFootballRateLimitWarning()
    const db = admin.firestore()
    let apiKey: string

    try {
      apiKey = resolveApiFootballKey()
    } catch (error: unknown) {
      console.error('[updateLiveFixtures]', error instanceof Error ? error.message : error)
      return null
    }

    try {
      const gameweeksSnapshot = await db.collection('gameweeks').where('status', '==', 'active').get()

      if (gameweeksSnapshot.empty) {
        console.log('[updateLiveFixtures] No active gameweeks; exiting with 0 API calls')
        return null
      }

      for (const gameweekDoc of gameweeksSnapshot.docs) {
        const gameweekId = gameweekDoc.id

        try {
          const fixturesSnapshot = await db.collection('gameweeks').doc(gameweekId).collection('fixtures').get()

          if (fixturesSnapshot.empty) {
            continue
          }

          const fixtureDocs = fixturesSnapshot.docs
          const idsToFetch: number[] = []

          for (const fixtureDoc of fixtureDocs) {
            const fixtureData = fixtureDoc.data()
            const fixtureId = fixtureData.fixtureId as number | undefined
            if (!fixtureId) continue

            const cachedFixture = fixtureData.fixture as APIFootballFixture | undefined
            const pollCtx = extractFixturePollContext(cachedFixture)

            if (fixtureNeedsLiveApiPoll(pollCtx)) {
              idsToFetch.push(fixtureId)
            }
          }

          if (idsToFetch.length === 0) {
            console.log(
              `[updateLiveFixtures] Gameweek ${gameweekId}: no fixtures in live/scoring window; 0 API calls`
            )
            continue
          }

          let updatedFixtures: APIFootballFixture[]
          try {
            updatedFixtures = await fetchFixturesByIdsBatched(apiKey, idsToFetch)
          } catch (error: unknown) {
            if (error instanceof ApiFootballRateLimitError) {
              logApiFootballRateLimitWarning('updateLiveFixtures')
              return null
            }
            throw error
          }

          const fixtureMap = new Map<number, APIFootballFixture>()
          for (const fixture of updatedFixtures) {
            fixtureMap.set(fixture.fixture.id, fixture)
          }

          const batch = db.batch()
          let updateCount = 0

          for (const fixtureDoc of fixtureDocs) {
            const fixtureData = fixtureDoc.data()
            const fixtureId = fixtureData.fixtureId as number

            const updatedFixture = fixtureMap.get(fixtureId)
            if (!updatedFixture) {
              continue
            }

            const currentFixture = fixtureData.fixture as APIFootballFixture | undefined
            const patch = buildLiveFixturePatch(currentFixture, fixtureData.matchCentre, updatedFixture)
            if (!patch) {
              continue
            }

            const fixtureRef = db.collection('gameweeks').doc(gameweekId).collection('fixtures').doc(fixtureDoc.id)

            batch.update(fixtureRef, {
              ...(patch.fixture ? { fixture: patch.fixture } : {}),
              matchCentre: {
                ...patch.matchCentre,
                updatedAt: admin.firestore.FieldValue.serverTimestamp(),
              },
            })

            updateCount++
          }

          if (updateCount > 0) {
            await batch.commit()
            console.log(
              `[updateLiveFixtures] Gameweek ${gameweekId}: updated ${updateCount} fixture(s); API fixtures requested: ${idsToFetch.length}`
            )
          }
        } catch (error: unknown) {
          console.error(`[updateLiveFixtures] Error processing gameweek ${gameweekId}:`, error)
        }
      }

      return null
    } catch (error: unknown) {
      if (error instanceof ApiFootballRateLimitError) {
        logApiFootballRateLimitWarning('updateLiveFixtures')
        return null
      }
      console.error('[updateLiveFixtures] Error in live fixture update:', error)
      return null
    }
  })

/**
 * Refresh pre-match 1X2 bookmaker odds for active gameweek fixtures (every 3 hours).
 * Snapshots freeze at kickoff; no live odds polling.
 */
export const refreshPreMatchOdds = functions
  .runWith(scheduledOpts)
  .pubsub.schedule('every 3 hours')
  .onRun(async () => {
    resetApiFootballRateLimitWarning()
    const db = admin.firestore()
    let apiKey: string

    try {
      apiKey = resolveApiFootballKey()
    } catch (error: unknown) {
      console.error(
        '[refreshPreMatchOdds]',
        error instanceof Error ? error.message : error
      )
      return null
    }

    try {
      const stats = await syncPreMatchOddsForActiveGameweeks(db, apiKey)
      console.log(
        `[refreshPreMatchOdds] fixturesChecked=${stats.fixturesChecked} apiCalls=${stats.apiCalls} updated=${stats.updated}`
      )
      return null
    } catch (error: unknown) {
      if (error instanceof ApiFootballRateLimitError) {
        logApiFootballRateLimitWarning('refreshPreMatchOdds')
        return null
      }
      console.error('[refreshPreMatchOdds] Error:', error)
      return null
    }
  })

/**
 * Injuries, suspensions, last formation, and comparison while picks are still open.
 * Stops at the slate deadline. Events and confirmed XIs stay on the live ids= poll.
 */
export const refreshMatchDossier = functions
  .runWith(scheduledOpts)
  .pubsub.schedule('every 15 minutes')
  .onRun(async () => {
    resetApiFootballRateLimitWarning()
    const db = admin.firestore()
    let apiKey: string

    try {
      apiKey = resolveApiFootballKey()
    } catch (error: unknown) {
      console.error('[refreshMatchDossier]', error instanceof Error ? error.message : error)
      return null
    }

    try {
      const stats = await syncMatchDossierForActiveGameweeks(db, apiKey)
      console.log(
        `[refreshMatchDossier] fixturesChecked=${stats.fixturesChecked} apiCalls=${stats.apiCalls} updated=${stats.updated}`
      )
      return null
    } catch (error: unknown) {
      if (error instanceof ApiFootballRateLimitError) {
        logApiFootballRateLimitWarning('refreshMatchDossier')
        return null
      }
      console.error('[refreshMatchDossier] Error:', error)
      return null
    }
  })

/**
 * Auto-scoring: award points for finished matches (every 5 minutes).
 */
export const autoScoring = functions
  .runWith(scheduledOpts)
  .pubsub.schedule('every 5 minutes')
  .onRun(async () => {
    resetApiFootballRateLimitWarning()
    const db = admin.firestore()
    let apiKey: string

    try {
      apiKey = resolveApiFootballKey()
    } catch (error: unknown) {
      console.error('[autoScoring]', error instanceof Error ? error.message : error)
      return null
    }

    try {
      const gameweeksSnapshot = await db.collection('gameweeks').where('status', '==', 'active').get()

      if (gameweeksSnapshot.empty) {
        console.log('[autoScoring] No active gameweeks; exiting with 0 API calls')
        return null
      }

      let totalAwarded = 0
      let totalProcessed = 0
      const gameweeksToRefreshStandings = new Set<string>()

      for (const gameweekDoc of gameweeksSnapshot.docs) {
        const gameweekId = gameweekDoc.id

        try {
          const fixturesSnapshot = await db.collection('gameweeks').doc(gameweekId).collection('fixtures').get()

          if (fixturesSnapshot.empty) {
            continue
          }

          const fixtureMap = new Map<number, admin.firestore.DocumentSnapshot>()
          const idsToFetch: number[] = []

          for (const fixtureDoc of fixturesSnapshot.docs) {
            const fixtureData = fixtureDoc.data()
            const fixtureId = fixtureData.fixtureId as number | undefined
            if (!fixtureId) continue

            const cachedFixture = fixtureData.fixture as APIFootballFixture | undefined
            const pollCtx = extractFixturePollContext(cachedFixture)
            const hasUnawarded = await fixtureHasUnawardedPredictions(db, fixtureId)

            if (!fixtureNeedsScoringApiPoll(pollCtx, hasUnawarded)) {
              continue
            }

            idsToFetch.push(fixtureId)
            fixtureMap.set(fixtureId, fixtureDoc)
          }

          if (idsToFetch.length === 0) {
            console.log(`[autoScoring] Gameweek ${gameweekId}: nothing to score; 0 API calls`)
            continue
          }

          let updatedFixtures: APIFootballFixture[]
          try {
            updatedFixtures = await fetchFixturesByIdsBatched(apiKey, idsToFetch)
          } catch (error: unknown) {
            if (error instanceof ApiFootballRateLimitError) {
              logApiFootballRateLimitWarning('autoScoring')
              return null
            }
            throw error
          }

          const fixtureResultsMap = new Map<number, APIFootballFixture>()
          for (const fixture of updatedFixtures) {
            fixtureResultsMap.set(fixture.fixture.id, fixture)
          }

          for (const fixtureId of idsToFetch) {
            const fixtureResult = fixtureResultsMap.get(fixtureId)
            if (!fixtureResult) {
              continue
            }

            // Scored on the 90-minute result; extra time and penalties don't count.
            const winner = determineMatchWinner(fixtureResult)
            if (!winner) {
              continue
            }
            const regulationScore = getRegulationScore(fixtureResult)

            try {
              const predictionsRef = db.collection('predictions').doc(String(fixtureId)).collection('entries')

              const predictionsSnapshot = await predictionsRef.get()

              if (predictionsSnapshot.empty) {
                continue
              }

              const batch = db.batch()
              let batchCount = 0
              const maxBatchSize = 500

              const userStatsUpdates = new Map<
                string,
                { pointsIncrement: number; correctIncrement: number; totalIncrement: number }
              >()

              for (const predictionDoc of predictionsSnapshot.docs) {
                const prediction = predictionDoc.data()

                if (prediction.awarded === true) {
                  continue
                }

                const uid = prediction.uid || predictionDoc.id
                const pick = prediction.pick

                if (!pick || (pick !== 'H' && pick !== 'D' && pick !== 'A')) {
                  continue
                }

                const isCorrect = pick === winner
                const points = isCorrect ? 1 : 0

                const predictionRef = db.collection('predictions').doc(String(fixtureId)).collection('entries').doc(predictionDoc.id)

                batch.update(predictionRef, {
                  awarded: true,
                  points: points,
                  correct: isCorrect,
                  status: fixtureResult.fixture.status.short,
                  // The 90-minute score the pick was scored on (not the AET/PEN final).
                  result: regulationScore
                    ? {
                        homeGoals: regulationScore.home,
                        awayGoals: regulationScore.away,
                      }
                    : null,
                })

                batchCount++

                if (!userStatsUpdates.has(uid)) {
                  userStatsUpdates.set(uid, {
                    pointsIncrement: 0,
                    correctIncrement: 0,
                    totalIncrement: 0,
                  })
                }

                const stats = userStatsUpdates.get(uid)!
                stats.totalIncrement += 1
                if (isCorrect) {
                  stats.correctIncrement += 1
                  stats.pointsIncrement += 1
                }

                if (batchCount >= maxBatchSize) {
                  await batch.commit()
                  totalProcessed += batchCount
                  batchCount = 0
                }
              }

              if (batchCount > 0) {
                await batch.commit()
                totalProcessed += batchCount
                gameweeksToRefreshStandings.add(gameweekId)
              }

              for (const [uid, stats] of userStatsUpdates.entries()) {
                try {
                  await db.runTransaction(async (transaction) => {
                    const userRef = db.collection('users').doc(uid)
                    const userDoc = await transaction.get(userRef)

                    if (!userDoc.exists) {
                      return
                    }

                    const currentData = userDoc.data()
                    const currentTotal = (currentData?.totalPredictions || 0) + stats.totalIncrement
                    const currentCorrect = (currentData?.correctPredictions || 0) + stats.correctIncrement
                    const accuracy = currentTotal > 0 ? Math.round((currentCorrect / currentTotal) * 100) : 0

                    transaction.update(userRef, {
                      points: admin.firestore.FieldValue.increment(stats.pointsIncrement),
                      totalPredictions: currentTotal,
                      correctPredictions: currentCorrect,
                      accuracy: accuracy,
                    })
                  })

                  if (stats.pointsIncrement > 0) {
                    totalAwarded += stats.pointsIncrement
                  }
                } catch (error: unknown) {
                  console.error(`[autoScoring] Error updating user ${uid}:`, error)
                }
              }
            } catch (error: unknown) {
              console.error(`[autoScoring] Error processing fixture ${fixtureId}:`, error)
            }
          }
        } catch (error: unknown) {
          console.error(`[autoScoring] Error processing gameweek ${gameweekId}:`, error)
        }
      }

      if (totalProcessed > 0 || totalAwarded > 0) {
        console.log(`[autoScoring] Processed ${totalProcessed} predictions; awarded ${totalAwarded} points`)
      }

      for (const gameweekId of gameweeksToRefreshStandings) {
        try {
          await refreshStandingsAfterGameweekActivity(db, gameweekId)
        } catch (standingsError: unknown) {
          console.error(`[autoScoring] standings refresh failed for ${gameweekId}:`, standingsError)
        }
      }

      // v1.2.11: build/refresh weeklyStandings for active rounds that are missing, dirty
      // (a save since the last build) or just locked, so Rankings never lists entries.
      try {
        const stale = gameweeksSnapshot.docs.filter(
          (d) => !gameweeksToRefreshStandings.has(d.id)
        )
        const rebuilt = await refreshStaleActiveWeeklyStandings(db, stale)
        if (rebuilt.length > 0) {
          console.log(`[autoScoring] weeklyStandings rebuilt: ${rebuilt.join(', ')}`)
        }
      } catch (weeklyError: unknown) {
        console.error('[autoScoring] weeklyStandings pass failed:', weeklyError)
      }

      try {
        await rebuildHomePlayCatalog(db)
      } catch (catalogError: unknown) {
        console.error('[autoScoring] homePlay catalog rebuild failed:', catalogError)
      }

      return null
    } catch (error: unknown) {
      if (error instanceof ApiFootballRateLimitError) {
        logApiFootballRateLimitWarning('autoScoring')
        return null
      }
      console.error('[autoScoring] Error in auto-scoring:', error)
      return null
    }
  })

async function archiveOtherActiveFlagshipWeeks(
  db: admin.firestore.Firestore,
  keepGameweekId: string
): Promise<void> {
  const snapshot = await db.collection('gameweeks').where('status', '==', 'active').get()
  const batch = db.batch()
  let count = 0

  snapshot.docs.forEach((docSnap) => {
    if (docSnap.id === keepGameweekId) {
      return
    }
    if (!isFlagshipGameweek(docSnap.data())) {
      return
    }
    batch.update(docSnap.ref, {
      status: 'archived',
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })
    count++
  })

  if (count > 0) {
    await batch.commit()
    console.log(
      `[gameweek] Archived ${count} other active flagship week(s); keeping ${keepGameweekId}`
    )
  }
}

async function awardPodiumIfNeeded(
  db: admin.firestore.Firestore,
  gameweekId: string,
  after: FirebaseFirestore.DocumentData
): Promise<void> {
  const fixtureIds: number[] = after?.fixtureIds || []
  if (fixtureIds.length === 0) {
    return
  }

  const entryGroups: Array<Array<{ uid: string; awarded?: boolean; points?: number }>> = []

  for (const fixtureId of fixtureIds) {
    const entriesSnapshot = await db
      .collection('predictions')
      .doc(String(fixtureId))
      .collection('entries')
      .get()

    entryGroups.push(
      entriesSnapshot.docs.map((docSnap) => {
        const data = docSnap.data()
        return {
          uid: (data.uid || docSnap.id) as string,
          awarded: data.awarded,
          points: data.points,
        }
      })
    )
  }

  const weeklyPointsByUid = buildWeeklyPointsByUid(entryGroups)
  const podium = rankPodiumFromWeeklyPoints(weeklyPointsByUid)
  const gameweekRef = db.collection('gameweeks').doc(gameweekId)

  const outcome = await db.runTransaction((tx) =>
    applyPodiumAwardInTransaction(tx, gameweekRef, gameweekId, podium)
  )

  if (outcome === 'skipped-already-awarded') {
    console.log(`[onGameweekUpdate] Podium already awarded for ${gameweekId}; skipping duplicate delivery`)
  }
}

export const onGameweekUpdate = functions.firestore
  .document('gameweeks/{gameweekId}')
  .onUpdate(async (change, context) => {
    const db = admin.firestore()
    const gameweekId = context.params.gameweekId as string
    const before = change.before.data()
    const after = change.after.data()

    const prevStatus = before?.status
    const newStatus = after?.status

    try {
      if (shouldEnforceSingleActiveFlagshipOnWrite(prevStatus, newStatus, after)) {
        await archiveOtherActiveFlagshipWeeks(db, gameweekId)
      }

      const becameCompleted = prevStatus !== 'completed' && newStatus === 'completed'

      if (becameCompleted) {
        try {
          await finalizePendingLeavesForGameweek(db, gameweekId)
        } catch (finalizeError) {
          console.error(`[onGameweekUpdate] finalize pending leaves failed for ${gameweekId}:`, finalizeError)
        }
      }

      if (
        !shouldAwardPodiumBonuses(prevStatus, newStatus, after?.podiumAwardedAt)
      ) {
        if (becameCompleted) {
          await refreshStandingsAfterGameweekActivity(db, gameweekId)
        }
        return null
      }

      await awardPodiumIfNeeded(db, gameweekId, after)
      await refreshStandingsAfterGameweekActivity(db, gameweekId)
      return null
    } catch (error: unknown) {
      console.error(`[onGameweekUpdate] Error processing gameweek ${gameweekId}:`, error)
      throw error
    }
  })

export const onGameweekCreate = functions.firestore
  .document('gameweeks/{gameweekId}')
  .onCreate(async (snap, context) => {
    const db = admin.firestore()
    const gameweekId = context.params.gameweekId as string
    const data = snap.data()

    if (data?.status === 'active' && isFlagshipGameweek(data)) {
      await archiveOtherActiveFlagshipWeeks(db, gameweekId)
    }

    if (isFlagshipGameweek(data)) {
      await assignGameweekToActiveSeason(db, gameweekId, data)
    }

    return null
  })

export const trackReferralSignup = functions.https.onCall(async (data: { referralCode?: string }, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in to process referral')
  }

  const referralCode = typeof data?.referralCode === 'string' ? data.referralCode.trim() : ''
  if (!referralCode) {
    throw new functions.https.HttpsError('invalid-argument', 'referralCode is required')
  }

  const trimmedCode = referralCode.toUpperCase()
  const newUserUid = context.auth.uid
  const db = admin.firestore()

  try {
    const usersSnapshot = await db.collection('users').where('referralCode', '==', trimmedCode).limit(1).get()
    if (usersSnapshot.empty) {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid referral code')
    }

    const referrerDoc = usersSnapshot.docs[0]
    const referrerUid = referrerDoc.id

    if (referrerUid === newUserUid) {
      throw new functions.https.HttpsError('invalid-argument', 'Self-referral is not allowed')
    }

    const newUserSnap = await db.collection('users').doc(newUserUid).get()
    if (!newUserSnap.exists) {
      throw new functions.https.HttpsError('failed-precondition', 'User profile not found')
    }
    const newUserData = newUserSnap.data() || {}
    const createdAt = newUserData.createdAt
    const createdMs =
      createdAt && typeof createdAt.toMillis === 'function' ? createdAt.toMillis() : 0
    const NEW_SIGNUP_REFERRAL_WINDOW_MS = 24 * 60 * 60 * 1000
    if (!createdMs || Date.now() - createdMs > NEW_SIGNUP_REFERRAL_WINDOW_MS) {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Referral rewards apply only to new sign-ups'
      )
    }

    const referralId = `${referrerUid}_${newUserUid}`
    const referralRef = db.collection('referrals').doc(referralId)
    const referrerRef = db.collection('users').doc(referrerUid)

    await db.runTransaction(async (tx) => {
      const existing = await tx.get(referralRef)
      if (existing.exists) {
        throw new functions.https.HttpsError('already-exists', 'Referral already exists')
      }
      tx.set(referralRef, {
        referrerUid,
        referredUid: newUserUid,
        referralCode: trimmedCode,
        status: 'completed',
        pointsAwarded: 5,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        completedAt: admin.firestore.FieldValue.serverTimestamp(),
      })
      tx.update(referrerRef, {
        referralPoints: admin.firestore.FieldValue.increment(5),
        lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
      })
    })

    return { success: true }
  } catch (error: unknown) {
    if (error instanceof functions.https.HttpsError) {
      throw error
    }
    console.error('[trackReferralSignup] Error:', error)
    throw new functions.https.HttpsError('internal', 'Failed to process referral')
  }
})

type AdminApiFootballRequest =
  | { action: 'searchFixtures'; from: string; to: string; league?: number; team?: number; status?: string; timezone?: string; season?: number }
  | { action: 'getStandings'; leagueId: number; season: number }
  | { action: 'searchPlayers'; query: string; league?: number; season?: number }

/**
 * Admin-only proxy for API-Football (keeps API key server-side).
 */
export { syncCrowdPickCounters } from './crowd-counters'
export { adminRunBackfills } from './ops-backfill'

export const onUserDocumentCreate = functions.firestore
  .document('users/{userId}')
  .onCreate(async (_snap, context) => {
    const uid = context.params.userId as string
    const db = admin.firestore()
    try {
      const { joined, skipped } = await provisionDefaultLeaguesForUser(db, uid)
      console.log(`[onUserDocumentCreate] default leagues uid=${uid} joined=${joined.join(',')} skipped=${skipped.join(',')}`)
    } catch (error) {
      console.error(`[onUserDocumentCreate] default leagues failed uid=${uid}:`, error)
    }
    return null
  })

export const leaveLeague = functions.https.onCall(leaveLeagueHandler)

export const claimHostPremium = functions.https.onCall(claimHostPremiumHandler)

export const hostCreateCompetition = functions.https.onCall(hostCreateCompetitionHandler)
export const hostUpdateCompetition = functions.https.onCall(hostUpdateCompetitionHandler)
export const hostArchiveCompetition = functions.https.onCall(hostArchiveCompetitionHandler)
export const hostListMyCompetitions = functions.https.onCall(hostListMyCompetitionsHandler)

export const hostSaveGameweek = functions.https.onCall(hostSaveGameweekHandler)
export const hostPublishGameweek = functions.https.onCall(hostPublishGameweekHandler)
export const hostListGameweeks = functions.https.onCall(hostListGameweeksHandler)

export const hostSearchFixtures = functions
  .runWith(scheduledOpts)
  .https.onCall(async (data, context) => {
    let apiKey: string
    try {
      apiKey = resolveApiFootballKey()
    } catch {
      throw new functions.https.HttpsError('failed-precondition', 'API_FOOTBALL_KEY not configured on functions')
    }
    try {
      return await hostSearchFixturesHandler(data, context, apiKey)
    } catch (error: unknown) {
      if (error instanceof functions.https.HttpsError) throw error
      console.error('[hostSearchFixtures] Error:', error)
      throw new functions.https.HttpsError(
        'internal',
        error instanceof Error ? error.message : 'Fixture search failed'
      )
    }
  })

export const saveGameweekPicks = functions
  .runWith({ minInstances: 1 })
  .https.onCall(saveGameweekPicksHandler)

export const adminApiFootball = functions
  .runWith(scheduledOpts)
  .https.onCall(async (data: AdminApiFootballRequest, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
    }

    const uid = context.auth.uid
    if (!(await isUserAdmin(uid))) {
      throw new functions.https.HttpsError('permission-denied', 'Admin only')
    }

    let apiKey: string
    try {
      apiKey = resolveApiFootballKey()
    } catch {
      throw new functions.https.HttpsError('failed-precondition', 'API_FOOTBALL_KEY not configured on functions')
    }

    try {
      switch (data?.action) {
        case 'searchFixtures': {
          const fixtures = await adminSearchFixtures(apiKey, {
            from: data.from,
            to: data.to,
            league: data.league,
            team: data.team,
            status: data.status,
            timezone: data.timezone,
            season: data.season,
          })
          return { fixtures }
        }
        case 'getStandings': {
          const standings = await adminGetStandings(apiKey, data.leagueId, data.season)
          return { standings }
        }
        case 'searchPlayers': {
          const players = await adminSearchPlayers(apiKey, data.query, data.league, data.season)
          return { players }
        }
        default:
          throw new functions.https.HttpsError('invalid-argument', 'Unknown action')
      }
    } catch (error: unknown) {
      if (error instanceof ApiFootballRateLimitError) {
        throw new functions.https.HttpsError('resource-exhausted', 'API-Football rate limit; try again shortly')
      }
      console.error('[adminApiFootball] Error:', error)
      throw new functions.https.HttpsError(
        'internal',
        error instanceof Error ? error.message : 'API-Football request failed'
      )
    }
  })
