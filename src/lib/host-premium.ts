import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'
import type { UserEntitlements } from '@/types/entitlements'

export function isHostPremiumActive(entitlements: UserEntitlements | undefined): boolean {
  if (!entitlements?.hostPremium) return false
  const expires = entitlements.hostPremiumExpiresAt
  if (expires && typeof expires.toMillis === 'function') {
    if (expires.toMillis() <= Date.now()) return false
  }
  return true
}

export async function claimHostPremium(): Promise<{ alreadyClaimed?: boolean }> {
  const fn = httpsCallable<unknown, { ok: true; alreadyClaimed?: boolean }>(
    functions,
    'claimHostPremium'
  )
  const res = await fn({})
  return { alreadyClaimed: res.data.alreadyClaimed }
}