import * as functions from 'firebase-functions'
import * as admin from 'firebase-admin'
import { loadHostLimits } from './host-settings'

type UserEntitlements = {
  hostPremium?: boolean
  hostPremiumSource?: string
  hostPremiumClaimedAt?: admin.firestore.Timestamp
  hostPremiumExpiresAt?: admin.firestore.Timestamp | null
}

export function readHostPremiumActive(entitlements: UserEntitlements | undefined): boolean {
  if (!entitlements?.hostPremium) return false
  const expires = entitlements.hostPremiumExpiresAt
  if (expires && typeof expires.toMillis === 'function') {
    if (expires.toMillis() <= Date.now()) return false
  }
  return true
}

export async function assertHostPremium(
  db: admin.firestore.Firestore,
  uid: string
): Promise<void> {
  const userSnap = await db.collection('users').doc(uid).get()
  if (!userSnap.exists) {
    throw new functions.https.HttpsError('failed-precondition', 'User profile required')
  }
  const entitlements = userSnap.data()?.entitlements as UserEntitlements | undefined
  if (!readHostPremiumActive(entitlements)) {
    throw new functions.https.HttpsError('permission-denied', 'Host premium required')
  }
}

export async function claimHostPremiumHandler(
  data: unknown,
  context: functions.https.CallableContext
): Promise<{ ok: true; alreadyClaimed?: boolean }> {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in')
  }
  const uid = context.auth.uid
  const db = admin.firestore()
  const limits = await loadHostLimits(db)
  if (!limits.betaClaimEnabled) {
    throw new functions.https.HttpsError('failed-precondition', 'Beta host claim is disabled')
  }

  const userRef = db.collection('users').doc(uid)
  const userSnap = await userRef.get()
  if (!userSnap.exists) {
    throw new functions.https.HttpsError('failed-precondition', 'User profile required')
  }

  const existing = userSnap.data()?.entitlements as UserEntitlements | undefined
  if (readHostPremiumActive(existing)) {
    return { ok: true, alreadyClaimed: true }
  }

  const now = admin.firestore.Timestamp.now()
  await userRef.set(
    {
      entitlements: {
        hostPremium: true,
        hostPremiumSource: 'beta_claim',
        hostPremiumClaimedAt: now,
        hostPremiumExpiresAt: null,
      },
      lastUpdated: now,
    },
    { merge: true }
  )

  return { ok: true }
}