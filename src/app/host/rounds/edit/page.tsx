'use client'

import { Suspense, useEffect, useState } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { AppShell } from '@/components/dashboard/AppShell'
import { PicksBackNav } from '@/components/dashboard/PicksBackNav'
import { NotSignedIn } from '@/components/dashboard/NotSignedIn'
import { useAuth } from '@/lib/AuthProvider'
import { getCompetitionById } from '@/lib/competitions'
import type { CompetitionDocument } from '@/types/competition'
import { HostGameweekEditor } from '@/components/host/HostGameweekEditor'
import { Loader2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { hostManageHref } from '@/lib/host-routes'

function HostEditRoundPageContent() {
  const searchParams = useSearchParams()
  const competitionId = searchParams.get('competitionId')?.trim() ?? ''
  const gameweekId = searchParams.get('gameweekId')?.trim() ?? ''
  const t = useTranslations('host')
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const [competition, setCompetition] = useState<CompetitionDocument | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!competitionId) return
    void getCompetitionById(competitionId)
      .then(setCompetition)
      .finally(() => setLoading(false))
  }, [competitionId])

  if (authLoading) return null
  if (!user) {
    return (
      <AppShell>
        <NotSignedIn />
      </AppShell>
    )
  }

  if (!competitionId || !gameweekId) {
    router.replace('/host/')
    return null
  }

  const manageHref = hostManageHref(competitionId)

  return (
    <AppShell username={user.displayName ?? undefined}>
      <div className="px-4 py-6 pb-24 space-y-4 max-w-2xl mx-auto">
        <PicksBackNav href={manageHref}>{t('back')}</PicksBackNav>
        {loading || !competition ? (
          <Loader2 className="animate-spin text-ivory/50 mx-auto block" />
        ) : (
          <HostGameweekEditor
            competition={competition}
            gameweekId={gameweekId}
            onSuccess={() => router.push(manageHref)}
            onCancel={() => router.push(manageHref)}
          />
        )}
      </div>
    </AppShell>
  )
}

export default function HostEditRoundPage() {
  return (
    <Suspense fallback={null}>
      <HostEditRoundPageContent />
    </Suspense>
  )
}