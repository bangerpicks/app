'use client'

import { useMemo } from 'react'
import { useUserProfile } from '@/lib/UserProfileProvider'
import { isHostPremiumActive } from '@/lib/host-premium'

export function useHostPremium() {
  const { profile, loading } = useUserProfile()
  const isHostPremium = useMemo(
    () => isHostPremiumActive(profile?.entitlements),
    [profile?.entitlements]
  )
  return { isHostPremium, loading, profile }
}