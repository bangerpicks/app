import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'
import { assertHostPremium } from './host-premium'
import { loadHostLimits } from './host-settings'
import { assertCompetitionOwner } from './host-competition-utils'
import { writeGameweekFixturesAdmin } from './gameweek-fixtures-write'
import { rebuildHomePlayCatalog } from './home-catalog'
import type { HostGameweekInput } from './host-types'

function validateGameweekTimes(input: HostGameweekInput): {
  startDate: admin.firestore.Timestamp
  endDate: admin.firestore.Timestamp
  lockAt: admin.firestore.Timestamp
} {
  const { startDateMs, endDateMs, lockAtMs } = input
  if (!Number.isFinite(startDateMs) || !Number.isFinite(endDateMs) || !Number.isFinite(lockAtMs)) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid round dates')
  }
  if (lockAtMs > startDateMs) {
    throw new functions.https.HttpsError('invalid-argument', 'Pick lock must be before first kickoff')
  }
  return {
    startDate: admin.firestore.Timestamp.fromMillis(startDateMs),
    endDate: admin.firestore.Timestamp.fromMillis(endDateMs),
    lockAt: admin.firestore.Timestamp.fromMillis(lockAtMs),
  }
}

async function countDraftRounds(
  db: admin.firestore.Firestore,
  competitionId: string
): Promise<number> {
  const snap = await db
    .collection('gameweeks')
    .where('competitionId', '==', competitionId)
    .where('status', '==', 'draft')
    .get()
  return snap.size
}

export async function hostSaveGameweekHandler(
  data: HostGameweekInput,
  context: functions.https.CallableContext
): Promise<{ ok: true; gameweekId: string }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)
  const limits = await loadHostLimits(db)

  const competitionId = data?.competitionId?.trim()
  if (!competitionId) {
    throw new functions.https.HttpsError('invalid-argument', 'competitionId required')
  }
  await assertCompetitionOwner(db, uid, competitionId)

  const name = data.name?.trim()
  if (!name) {
    throw new functions.https.HttpsError('invalid-argument', 'Round name is required')
  }

  const fixtureIds = data.fixtureIds ?? []
  if (fixtureIds.length < 1 || fixtureIds.length > 10) {
    throw new functions.https.HttpsError('invalid-argument', 'Select 1–10 fixtures')
  }
  if (!data.fixtures?.length) {
    throw new functions.https.HttpsError('invalid-argument', 'Fixture payloads required')
  }

  const times = validateGameweekTimes(data)
  const now = admin.firestore.Timestamp.now()
  const isNew = !data.gameweekId?.trim()
  let gameweekId = data.gameweekId?.trim() || ''

  if (isNew) {
    const draftCount = await countDraftRounds(db, competitionId)
    if (draftCount >= limits.maxDraftRoundsPerCompetition) {
      throw new functions.https.HttpsError(
        'resource-exhausted',
        `Maximum ${limits.maxDraftRoundsPerCompetition} draft rounds`
      )
    }
    gameweekId = `gw-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    await db.collection('gameweeks').doc(gameweekId).set({
      gameweekId,
      name,
      description: data.description?.trim() || '',
      startDate: times.startDate,
      endDate: times.endDate,
      deadline: times.lockAt,
      lockAt: times.lockAt,
      status: 'draft',
      fixtureIds,
      createdBy: uid,
      createdAt: now,
      updatedAt: now,
      playerCount: 0,
      competitionId,
      type: 'community',
    })
  } else {
    const gwRef = db.collection('gameweeks').doc(gameweekId)
    const gwSnap = await gwRef.get()
    if (!gwSnap.exists) {
      throw new functions.https.HttpsError('not-found', 'Round not found')
    }
    const gw = gwSnap.data()
    if (gw?.competitionId !== competitionId || gw?.createdBy !== uid) {
      throw new functions.https.HttpsError('permission-denied', 'Not round owner')
    }
    if (gw?.status !== 'draft') {
      throw new functions.https.HttpsError('failed-precondition', 'Only draft rounds can be edited')
    }
    await gwRef.update({
      name,
      description: data.description?.trim() || '',
      startDate: times.startDate,
      endDate: times.endDate,
      deadline: times.lockAt,
      lockAt: times.lockAt,
      fixtureIds,
      updatedAt: now,
    })
  }

  const writtenIds = await writeGameweekFixturesAdmin(db, gameweekId, data.fixtures, uid)
  if (writtenIds.length !== fixtureIds.length) {
    await db.collection('gameweeks').doc(gameweekId).update({ fixtureIds: writtenIds, updatedAt: now })
  }

  return { ok: true, gameweekId }
}

export async function hostPublishGameweekHandler(
  data: { competitionId: string; gameweekId: string },
  context: functions.https.CallableContext
): Promise<{ ok: true; gameweekId: string }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)

  const competitionId = data?.competitionId?.trim()
  const gameweekId = data?.gameweekId?.trim()
  if (!competitionId || !gameweekId) {
    throw new functions.https.HttpsError('invalid-argument', 'competitionId and gameweekId required')
  }
  await assertCompetitionOwner(db, uid, competitionId)

  const gwRef = db.collection('gameweeks').doc(gameweekId)
  const gwSnap = await gwRef.get()
  if (!gwSnap.exists) {
    throw new functions.https.HttpsError('not-found', 'Round not found')
  }
  const gw = gwSnap.data()
  if (gw?.competitionId !== competitionId || gw?.createdBy !== uid) {
    throw new functions.https.HttpsError('permission-denied', 'Not round owner')
  }
  if (gw?.status !== 'draft') {
    throw new functions.https.HttpsError('failed-precondition', 'Round is not a draft')
  }

  const fixtures = await gwRef.collection('fixtures').get()
  if (fixtures.empty || fixtures.size > 10) {
    throw new functions.https.HttpsError('failed-precondition', 'Round must have 1–10 fixtures')
  }

  const now = admin.firestore.Timestamp.now()
  await gwRef.update({ status: 'active', updatedAt: now })
  await db.collection('competitions').doc(competitionId).update({
    activeGameweekId: gameweekId,
    updatedAt: now,
  })

  try {
    await rebuildHomePlayCatalog(db)
  } catch (err) {
    console.error('[hostPublishGameweek] catalog rebuild failed:', err)
  }

  return { ok: true, gameweekId }
}

export async function hostListGameweeksHandler(
  data: { competitionId: string },
  context: functions.https.CallableContext
): Promise<{ items: Array<Record<string, unknown>> }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)

  const competitionId = data?.competitionId?.trim()
  if (!competitionId) {
    throw new functions.https.HttpsError('invalid-argument', 'competitionId required')
  }
  await assertCompetitionOwner(db, uid, competitionId)

  const snap = await db
    .collection('gameweeks')
    .where('competitionId', '==', competitionId)
    .get()

  const items = snap.docs
    .map(
      (d) =>
        ({ gameweekId: d.id, ...d.data() }) as Record<string, unknown> & {
          gameweekId: string
          updatedAt?: { toMillis?: () => number }
        }
    )
    .sort((a, b) => {
      const aMs = a.updatedAt?.toMillis?.() ?? 0
      const bMs = b.updatedAt?.toMillis?.() ?? 0
      return bMs - aMs
    })

  return { items }
}