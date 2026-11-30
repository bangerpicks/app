import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'

const RESERVED_IDS = new Set([
  'banger-world',
  'midweek-mayhem',
  'liguilla-loca',
  'catalog',
  'settings',
])

export function displayNameSearchKey(name: string): string {
  return name.trim().toLowerCase()
}

export function slugifyDisplayName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
  return slug || 'league'
}

export function buildCommunityCompetitionId(displayName: string, uid: string): string {
  const slug = slugifyDisplayName(displayName)
  const shortUid = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8)
  return `community-${slug}-${shortUid}`.slice(0, 64)
}

export function assertValidCompetitionId(competitionId: string): void {
  const id = competitionId.trim()
  if (!id || id.length < 4 || id.length > 64) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid competition id')
  }
  if (RESERVED_IDS.has(id)) {
    throw new functions.https.HttpsError('invalid-argument', 'Competition id is reserved')
  }
  if (/^(league|cup)-/.test(id)) {
    throw new functions.https.HttpsError('invalid-argument', 'Competition id is reserved')
  }
}

export function normalizeJoinCode(raw: string): string {
  if (!raw || typeof raw !== 'string') return ''
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function isValidJoinCodeFormat(raw: string): boolean {
  const n = normalizeJoinCode(raw)
  return n.length >= 4 && n.length <= 16
}

export function randomJoinCode(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)]
  }
  return out
}

export async function assertCompetitionOwner(
  db: admin.firestore.Firestore,
  uid: string,
  competitionId: string
): Promise<admin.firestore.DocumentSnapshot> {
  const snap = await db.collection('competitions').doc(competitionId).get()
  if (!snap.exists) {
    throw new functions.https.HttpsError('not-found', 'Competition not found')
  }
  const data = snap.data()
  if (data?.ownerUid !== uid || data?.createdByHost !== true) {
    throw new functions.https.HttpsError('permission-denied', 'Not competition owner')
  }
  return snap
}

export async function countActiveHostCompetitions(
  db: admin.firestore.Firestore,
  uid: string
): Promise<number> {
  const snap = await db
    .collection('competitions')
    .where('ownerUid', '==', uid)
    .where('createdByHost', '==', true)
    .where('status', 'in', ['active', 'paused'])
    .get()
  return snap.size
}