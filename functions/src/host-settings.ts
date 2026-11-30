import * as admin from 'firebase-admin'
import type { HostLimits } from './host-types'

const DEFAULT_LIMITS: HostLimits = {
  betaClaimEnabled: true,
  defaultMaxMembers: 50,
  maxCompetitionsPerHost: 3,
  fixtureSearchDailyCap: 30,
  maxDraftRoundsPerCompetition: 5,
}

export async function loadHostLimits(db: admin.firestore.Firestore): Promise<HostLimits> {
  const snap = await db.collection('settings').doc('app').get()
  const hostPremium = snap.data()?.hostPremium as Record<string, unknown> | undefined
  if (!hostPremium || typeof hostPremium !== 'object') {
    return { ...DEFAULT_LIMITS }
  }
  return {
    betaClaimEnabled:
      typeof hostPremium.betaClaimEnabled === 'boolean'
        ? hostPremium.betaClaimEnabled
        : DEFAULT_LIMITS.betaClaimEnabled,
    defaultMaxMembers:
      typeof hostPremium.defaultMaxMembers === 'number'
        ? hostPremium.defaultMaxMembers
        : DEFAULT_LIMITS.defaultMaxMembers,
    maxCompetitionsPerHost:
      typeof hostPremium.maxCompetitionsPerHost === 'number'
        ? hostPremium.maxCompetitionsPerHost
        : DEFAULT_LIMITS.maxCompetitionsPerHost,
    fixtureSearchDailyCap:
      typeof hostPremium.fixtureSearchDailyCap === 'number'
        ? hostPremium.fixtureSearchDailyCap
        : DEFAULT_LIMITS.fixtureSearchDailyCap,
    maxDraftRoundsPerCompetition:
      typeof hostPremium.maxDraftRoundsPerCompetition === 'number'
        ? hostPremium.maxDraftRoundsPerCompetition
        : DEFAULT_LIMITS.maxDraftRoundsPerCompetition,
  }
}