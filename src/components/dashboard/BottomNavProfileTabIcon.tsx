'use client'

import { useEffect, useState } from 'react'
import type { DashboardNavIcon } from './dashboard-nav'
import { UserAvatar } from './UserAvatar'
import { useAuth } from '@/lib/AuthProvider'
import { getUserHeaderPhotoURL } from '@/lib/users'

interface BottomNavProfileTabIconProps {
  iconOutline: DashboardNavIcon
  iconSolid: DashboardNavIcon
  emphasized: boolean
  isActive: boolean
}

export function BottomNavProfileTabIcon({
  iconOutline,
  iconSolid,
  emphasized,
  isActive,
}: BottomNavProfileTabIconProps) {
  const { user, loading: authLoading } = useAuth()
  const [photoUrl, setPhotoUrl] = useState<string | undefined>()
  const iconClass = `h-7 w-7 shrink-0 text-midnight-violet sm:h-8 sm:w-8 ${
    emphasized ? 'opacity-100' : 'opacity-65'
  }`

  useEffect(() => {
    if (!user) {
      setPhotoUrl(undefined)
      return
    }

    let cancelled = false
    void getUserHeaderPhotoURL(user).then((url) => {
      if (!cancelled) {
        setPhotoUrl(url ?? undefined)
      }
    })

    return () => {
      cancelled = true
    }
  }, [user])

  if (authLoading) {
    return (
      <span
        className="h-7 w-7 shrink-0 rounded-full bg-midnight-violet/15 sm:h-8 sm:w-8"
        aria-hidden
      />
    )
  }

  if (!user) {
    const Icon = emphasized ? iconSolid : iconOutline
    return <Icon className={iconClass} aria-hidden="true" />
  }

  const displayName = user.displayName?.trim() || undefined

  return (
    <span
      className={`relative h-7 w-7 shrink-0 overflow-hidden rounded-full bg-midnight-violet/10 sm:h-8 sm:w-8 ${
        isActive
          ? 'ring-2 ring-midnight-violet'
          : emphasized
            ? 'ring-[1.5px] ring-midnight-violet/70'
            : 'ring-[1.5px] ring-midnight-violet/35 opacity-65'
      }`}
      aria-hidden="true"
    >
      <UserAvatar
        photoURL={photoUrl}
        displayName={displayName}
        showUserIcon
        iconClassName="h-3.5 w-3.5 sm:h-4 sm:w-4 text-midnight-violet/80"
      />
    </span>
  )
}