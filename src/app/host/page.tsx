'use client'

import { AppShell } from '@/components/dashboard/AppShell'
import { PicksBackNav } from '@/components/dashboard/PicksBackNav'
import { NotSignedIn } from '@/components/dashboard/NotSignedIn'
import { useAuth } from '@/lib/AuthProvider'
import { HostListClient } from '@/components/host/HostListClient'
import { MY_GAMES_HOME_PATH } from '@/lib/app-routes'
import { useTranslations } from 'next-intl'

export default function HostPage() {
  const t = useTranslations('host')
  const { user, loading } = useAuth()

  if (loading) return null
  if (!user) {
    return (
      <AppShell>
        <NotSignedIn />
      </AppShell>
    )
  }

  return (
    <AppShell username={user.displayName ?? undefined}>
      <div className="px-4 py-6 pb-24 space-y-4">
        <PicksBackNav href={MY_GAMES_HOME_PATH}>{t('back')}</PicksBackNav>
        <HostListClient />
      </div>
    </AppShell>
  )
}