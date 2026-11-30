import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'
import { assertHostPremium } from './host-premium'
import { loadHostLimits } from './host-settings'
import type { HostCreateCompetitionInput, HostUpdateCompetitionInput } from './host-types'
import {
  assertCompetitionOwner,
  assertValidCompetitionId,
  buildCommunityCompetitionId,
  countActiveHostCompetitions,
  displayNameSearchKey,
  isValidJoinCodeFormat,
  normalizeJoinCode,
  randomJoinCode,
} from './host-competition-utils'

async function syncJoinCode(
  db: admin.firestore.Firestore,
  competitionId: string,
  joinCode: string | null | undefined,
  enabled: boolean
): Promise<{ joinCode?: string; joinCodeEnabled: boolean }> {
  if (!enabled || !joinCode) {
    return { joinCodeEnabled: false }
  }
  const code = normalizeJoinCode(joinCode)
  if (!isValidJoinCodeFormat(code)) {
    throw new functions.https.HttpsError('invalid-argument', 'Join code must be 4–16 letters or numbers')
  }
  const existing = await db.collection('joinCodes').doc(code).get()
  if (existing.exists && existing.data()?.competitionId !== competitionId) {
    throw new functions.https.HttpsError('already-exists', 'Join code already in use')
  }
  await db.collection('joinCodes').doc(code).set({ competitionId })
  return { joinCode: code, joinCodeEnabled: true }
}

async function enrollOwnerMembership(
  db: admin.firestore.Firestore,
  uid: string,
  competitionId: string
): Promise<void> {
  const now = admin.firestore.Timestamp.now()
  const memRef = db.collection('users').doc(uid).collection('competitions').doc(competitionId)
  await memRef.set({
    competitionId,
    role: 'owner',
    joinedAt: now,
    joinedVia: 'default',
  })
  const homeRef = db.collection('users').doc(uid).collection('homeMembership').doc('summary')
  const homeSnap = await homeRef.get()
  if (homeSnap.exists) {
    await homeRef.set(
      {
        competitionIds: admin.firestore.FieldValue.arrayUnion(competitionId),
        updatedAt: now,
      },
      { merge: true }
    )
  } else {
    await homeRef.set({
      competitionIds: [competitionId],
      dismissedCompetitionIds: [],
      updatedAt: now,
    })
  }
}

export async function hostCreateCompetitionHandler(
  data: HostCreateCompetitionInput,
  context: functions.https.CallableContext
): Promise<{ ok: true; competitionId: string; joinCode?: string }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)
  const limits = await loadHostLimits(db)

  const displayName = data?.displayName?.trim()
  if (!displayName || displayName.length < 2 || displayName.length > 60) {
    throw new functions.https.HttpsError('invalid-argument', 'Display name must be 2–60 characters')
  }

  const activeCount = await countActiveHostCompetitions(db, uid)
  if (activeCount >= limits.maxCompetitionsPerHost) {
    throw new functions.https.HttpsError(
      'resource-exhausted',
      `You can host up to ${limits.maxCompetitionsPerHost} active competitions`
    )
  }

  const slateMode = data.slateMode === 'league_assisted' ? 'league_assisted' : 'manual'
  if (slateMode === 'league_assisted') {
    const leagueId = data.followedLeagueId
    if (typeof leagueId !== 'number' || leagueId <= 0) {
      throw new functions.https.HttpsError('invalid-argument', 'League is required for league-assisted mode')
    }
  }

  let competitionId = buildCommunityCompetitionId(displayName, uid)
  assertValidCompetitionId(competitionId)
  let attempt = 0
  while (attempt < 3) {
    const exists = await db.collection('competitions').doc(competitionId).get()
    if (!exists.exists) break
    competitionId = `${competitionId}-${attempt + 1}`.slice(0, 64)
    attempt++
  }

  const visibility = data.visibility === 'public' ? 'public' : 'unlisted'
  const joinCodeRaw = data.joinCode?.trim() || (data.joinCodeEnabled ? randomJoinCode() : '')
  const joinMeta = data.joinCodeEnabled
    ? await syncJoinCode(db, competitionId, joinCodeRaw, true)
    : { joinCodeEnabled: false as const }

  const now = admin.firestore.Timestamp.now()
  const payload: Record<string, unknown> = {
    displayName,
    displayName_esMX: data.displayName_esMX?.trim() || displayName,
    displayNameSearch: displayNameSearchKey(displayName),
    kind: 'community',
    visibility,
    status: 'active',
    memberCount: 1,
    activeGameweekId: null,
    activeSeasonId: null,
    ownerUid: uid,
    createdByHost: true,
    slateMode,
    searchKeywords: [displayNameSearchKey(displayName)],
    maxMembers: limits.defaultMaxMembers,
    featured: false,
    createdAt: now,
    updatedAt: now,
  }
  if (data.tagline?.trim()) payload.tagline = data.tagline.trim()
  if (data.tagline_esMX?.trim()) payload.tagline_esMX = data.tagline_esMX.trim()
  if (typeof data.followedLeagueId === 'number') {
    payload.followedLeagueId = data.followedLeagueId
    payload.primaryLeagueId = data.followedLeagueId
  }
  if (typeof data.followedLeagueSeason === 'number') {
    payload.followedLeagueSeason = data.followedLeagueSeason
  }
  if (data.hostTimezone?.trim()) payload.hostTimezone = data.hostTimezone.trim()
  if (joinMeta.joinCode) payload.joinCode = joinMeta.joinCode
  payload.joinCodeEnabled = joinMeta.joinCodeEnabled === true

  await db.collection('competitions').doc(competitionId).set(payload)
  await enrollOwnerMembership(db, uid, competitionId)

  return { ok: true, competitionId, joinCode: joinMeta.joinCode }
}

export async function hostUpdateCompetitionHandler(
  data: HostUpdateCompetitionInput,
  context: functions.https.CallableContext
): Promise<{ ok: true }> {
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

  const patch: Record<string, unknown> = { updatedAt: admin.firestore.Timestamp.now() }

  if (data.displayName !== undefined) {
    const name = data.displayName.trim()
    if (name.length < 2 || name.length > 60) {
      throw new functions.https.HttpsError('invalid-argument', 'Display name must be 2–60 characters')
    }
    patch.displayName = name
    patch.displayNameSearch = displayNameSearchKey(name)
  }
  if (data.displayName_esMX !== undefined) {
    patch.displayName_esMX = data.displayName_esMX.trim() || patch.displayName
  }
  if (data.tagline !== undefined) patch.tagline = data.tagline?.trim() || admin.firestore.FieldValue.delete()
  if (data.tagline_esMX !== undefined) {
    patch.tagline_esMX = data.tagline_esMX?.trim() || admin.firestore.FieldValue.delete()
  }
  if (data.visibility !== undefined) {
    patch.visibility = data.visibility === 'public' ? 'public' : 'unlisted'
  }
  if (data.slateMode !== undefined) {
    patch.slateMode = data.slateMode === 'league_assisted' ? 'league_assisted' : 'manual'
  }
  if (data.followedLeagueId !== undefined) {
    if (data.followedLeagueId === null) {
      patch.followedLeagueId = admin.firestore.FieldValue.delete()
      patch.primaryLeagueId = admin.firestore.FieldValue.delete()
    } else {
      patch.followedLeagueId = data.followedLeagueId
      patch.primaryLeagueId = data.followedLeagueId
    }
  }
  if (data.followedLeagueSeason !== undefined) {
    patch.followedLeagueSeason =
      data.followedLeagueSeason === null
        ? admin.firestore.FieldValue.delete()
        : data.followedLeagueSeason
  }
  if (data.hostTimezone !== undefined) {
    patch.hostTimezone =
      data.hostTimezone === null
        ? admin.firestore.FieldValue.delete()
        : data.hostTimezone.trim()
  }
  if (data.status === 'active' || data.status === 'paused') {
    patch.status = data.status
  }
  if (data.joinCodeEnabled !== undefined) {
    if (data.joinCodeEnabled) {
      const code = data.joinCode?.trim() || randomJoinCode()
      const joinMeta = await syncJoinCode(db, competitionId, code, true)
      patch.joinCode = joinMeta.joinCode
      patch.joinCodeEnabled = true
    } else {
      patch.joinCodeEnabled = false
    }
  } else if (data.joinCode !== undefined && data.joinCode) {
    const joinMeta = await syncJoinCode(db, competitionId, data.joinCode, true)
    patch.joinCode = joinMeta.joinCode
    patch.joinCodeEnabled = true
  }

  await db.collection('competitions').doc(competitionId).update(patch)
  return { ok: true }
}

export async function hostArchiveCompetitionHandler(
  data: { competitionId: string },
  context: functions.https.CallableContext
): Promise<{ ok: true }> {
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

  await db.collection('competitions').doc(competitionId).update({
    status: 'archived',
    activeGameweekId: null,
    joinCodeEnabled: false,
    updatedAt: admin.firestore.Timestamp.now(),
  })
  return { ok: true }
}

export async function hostListMyCompetitionsHandler(
  _data: unknown,
  context: functions.https.CallableContext
): Promise<{ items: Array<Record<string, unknown>> }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  await assertHostPremium(db, uid)

  const snap = await db
    .collection('competitions')
    .where('ownerUid', '==', uid)
    .where('createdByHost', '==', true)
    .get()

  const items = snap.docs
    .map((d) => ({ competitionId: d.id, ...d.data() }) as Record<string, unknown> & { competitionId: string })
    .filter((c) => c.status !== 'archived')
    .sort((a, b) => {
      const aName = String(a.displayName || a.competitionId)
      const bName = String(b.displayName || b.competitionId)
      return aName.localeCompare(bName)
    })

  return { items }
}