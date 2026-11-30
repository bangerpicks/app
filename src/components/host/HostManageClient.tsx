'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Loader2, Plus, Archive } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { CompetitionDocument } from '@/types/competition'
import { getCompetitionById } from '@/lib/competitions'
import { hostRoundEditHref, hostRoundNewHref } from '@/lib/host-routes'
import {
  hostArchiveCompetition,
  hostListGameweeks,
  hostPublishGameweek,
  hostUpdateCompetition,
  type HostGameweekSummary,
} from '@/lib/host-competitions'
import { HostSharePanel } from './HostSharePanel'

type HostManageClientProps = {
  competitionId: string
}

export function HostManageClient({ competitionId }: HostManageClientProps) {
  const t = useTranslations('host')
  const router = useRouter()
  const [competition, setCompetition] = useState<CompetitionDocument | null>(null)
  const [rounds, setRounds] = useState<HostGameweekSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [comp, gw] = await Promise.all([
        getCompetitionById(competitionId),
        hostListGameweeks(competitionId),
      ])
      setCompetition(comp)
      setRounds(gw)
    } catch {
      setError(t('loadError'))
    } finally {
      setLoading(false)
    }
  }, [competitionId, t])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleArchive() {
    if (!confirm(t('archiveConfirm'))) return
    setBusy(true)
    try {
      await hostArchiveCompetition(competitionId)
      router.push('/host/')
    } catch (err) {
      setError(err instanceof Error ? err.message : t('archiveError'))
    } finally {
      setBusy(false)
    }
  }

  async function toggleVisibility() {
    if (!competition) return
    const next = competition.visibility === 'public' ? 'unlisted' : 'public'
    setBusy(true)
    try {
      await hostUpdateCompetition({ competitionId, visibility: next })
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('updateError'))
    } finally {
      setBusy(false)
    }
  }

  async function publishRound(gameweekId: string) {
    setBusy(true)
    try {
      await hostPublishGameweek(competitionId, gameweekId)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('publishError'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="animate-spin text-ivory/60" />
      </div>
    )
  }

  if (!competition?.createdByHost) {
    return <p className="text-ivory/70">{t('notFound')}</p>
  }

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      <div>
        <h1 className="text-xl font-bold text-ivory">{competition.displayName}</h1>
        {competition.tagline && (
          <p className="text-sm text-ivory/60 mt-1">{competition.tagline}</p>
        )}
        <p className="text-xs text-ivory/40 mt-1">
          {competition.memberCount ?? 0} {t('members')}
        </p>
      </div>

      <HostSharePanel competition={competition} />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void toggleVisibility()}
          disabled={busy}
          className="text-sm px-3 py-1.5 rounded border border-ivory/20 text-ivory"
        >
          {competition.visibility === 'public' ? t('makeUnlisted') : t('makePublic')}
        </button>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-ivory">{t('rounds')}</h2>
          <Link
            href={hostRoundNewHref(competitionId)}
            className="inline-flex items-center gap-1 text-sm text-lime-yellow font-semibold"
          >
            <Plus size={16} />
            {t('newRound')}
          </Link>
        </div>
        <ul className="space-y-2">
          {rounds.map((gw) => (
            <li
              key={gw.gameweekId}
              className="flex items-center justify-between gap-2 rounded-lg border border-ivory/15 p-3"
            >
              <div>
                <p className="font-medium text-ivory">{gw.name}</p>
                <p className="text-xs text-ivory/50 capitalize">{gw.status}</p>
              </div>
              <div className="flex gap-2">
                {gw.status === 'draft' && (
                  <>
                    <Link
                      href={hostRoundEditHref(competitionId, gw.gameweekId)}
                      className="text-xs px-2 py-1 rounded bg-ivory/10 text-ivory"
                    >
                      {t('edit')}
                    </Link>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void publishRound(gw.gameweekId)}
                      className="text-xs px-2 py-1 rounded bg-lime-yellow text-midnight-violet font-semibold"
                    >
                      {t('publish')}
                    </button>
                  </>
                )}
                {gw.status === 'active' && competition.activeGameweekId === gw.gameweekId && (
                  <Link
                    href={`/picks/?id=${gw.gameweekId}`}
                    className="text-xs px-2 py-1 rounded bg-ivory/10 text-ivory"
                  >
                    {t('viewPicks')}
                  </Link>
                )}
              </div>
            </li>
          ))}
          {rounds.length === 0 && (
            <p className="text-sm text-ivory/50">{t('noRounds')}</p>
          )}
        </ul>
      </section>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleArchive()}
        className="inline-flex items-center gap-2 text-sm text-red-400"
      >
        <Archive size={16} />
        {t('archiveCompetition')}
      </button>
    </div>
  )
}