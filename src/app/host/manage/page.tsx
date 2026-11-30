'use client'

import { Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { AppShell } from '@/components/dashboard/AppShell'
import { PicksBackNav } from '@/components/dashboard/PicksBackNav'
import { NotSignedIn } from '@/components/dashboard/NotSignedIn'
import { useAuth } from '@/lib/AuthProvider'
import { HostManageClient } from '@/components/host/HostManageClient'
import { useTranslations } from 'next-intl'
import { HOST_HOME_PATH } from '@/lib/host-routes'

function HostManagePageContent() {
  const searchParams = useSearchParams()
  const competitionId = searchParams.get('competitionId')?.trim() ?? ''
  const t = useTranslations('host')
  const router = useRouter()
  const { user, loading } = useAuth()

  if (loading) return null
  if (!user) {
    return (
      <AppShell>
        <NotSignedIn />
      </AppShell>
    )
  }

  if (!competitionId) {
    router.replace(HOST_HOME_PATH)
    return null
  }

  return (
    <AppShell username={user.displayName ?? undefined}>
      <div className="px-4 py-6 pb-24 space-y-4">
        <PicksBackNav href={HOST_HOME_PATH}>{t('back')}</PicksBackNav>
        <HostManageClient competitionId={competitionId} />
      </div>
    </AppShell>
  )
}

export default function HostManagePage() {
  return (
    <Suspense fallback={null}>
      <HostManagePageContent />
    </Suspense>
  )
}