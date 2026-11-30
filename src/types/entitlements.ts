import type { Timestamp } from 'firebase/firestore'

export type HostPremiumSource = 'beta_claim' | 'stripe' | 'admin_grant'

export interface UserEntitlements {
  hostPremium?: boolean
  hostPremiumSource?: HostPremiumSource
  hostPremiumClaimedAt?: Timestamp
  hostPremiumExpiresAt?: Timestamp | null
}

export interface HostPremiumSettings {
  betaClaimEnabled?: boolean
  defaultMaxMembers?: number
  maxCompetitionsPerHost?: number
  fixtureSearchDailyCap?: number
  maxDraftRoundsPerCompetition?: number
}

export interface HostLimits {
  betaClaimEnabled: boolean
  defaultMaxMembers: number
  maxCompetitionsPerHost: number
  fixtureSearchDailyCap: number
  maxDraftRoundsPerCompetition: number
}