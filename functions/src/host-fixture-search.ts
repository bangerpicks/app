import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'
import { adminSearchFixtures } from './admin-api-football-handlers'
import { ApiFootballRateLimitError } from './api-football-client'
import { assertHostPremium } from './host-premium'
import { loadHostLimits } from './host-settings'
import { assertCompetitionOwner } from './host-competition-utils'

function utcDateKey(): string {
  return new Date().toISOString().slice(0, 10)
}

async function consumeSearchQuota(
  db: admin.firestore.Firestore,
  uid: string,
  cap: number
): Promise<void> {
  const day = utcDateKey()
  const ref = db.collection('users').doc(uid).collection('hostUsage').doc(`searchFixtures_${day}`)
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    const count = (snap.data()?.count as number) || 0
    if (count >= cap) {
      throw new functions.https.HttpsError(
        'resource-exhausted',
        'Daily fixture search limit reached'
      )
    }
    tx.set(
      ref,
      {
        count: count + 1,
        day,
        updatedAt: admin.firestore.Timestamp.now(),
      },
      { merge: true }
    )
  })
}

export type HostSearchFixturesRequest = {
  from: string
  to: string
  competitionId?: string
  league?: number
  team?: number
  status?: string
  timezone?: string
  season?: number
}

export async function hostSearchFixturesHandler(
  data: HostSearchFixturesRequest,
  context: functions.https.CallableContext,
  apiKey: string
): Promise<{ fixtures: unknown[] }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)
  const limits = await loadHostLimits(db)

  if (!data?.from || !data?.to) {
    throw new functions.https.HttpsError('invalid-argument', 'from and to dates required')
  }

  let league = data.league
  let season = data.season
  if (data.competitionId?.trim()) {
    await assertCompetitionOwner(db, uid, data.competitionId.trim())
    const comp = (await db.collection('competitions').doc(data.competitionId.trim()).get()).data()
    if (comp?.slateMode === 'league_assisted' && typeof comp.followedLeagueId === 'number') {
      league = comp.followedLeagueId
      if (typeof comp.followedLeagueSeason === 'number') {
        season = comp.followedLeagueSeason
      }
    }
  }

  await consumeSearchQuota(db, uid, limits.fixtureSearchDailyCap)

  try {
    const fixtures = await adminSearchFixtures(apiKey, {
      from: data.from,
      to: data.to,
      league,
      team: data.team,
      status: data.status,
      timezone: data.timezone,
      season,
    })
    return { fixtures }
  } catch (error) {
    if (error instanceof ApiFootballRateLimitError) {
      throw new functions.https.HttpsError('resource-exhausted', 'API-Football rate limit; try again shortly')
    }
    throw error
  }
}