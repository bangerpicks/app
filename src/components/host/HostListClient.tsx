'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Loader2, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { CompetitionDocument } from '@/types/competition'
import { hostListMyCompetitions } from '@/lib/host-competitions'
import { hostManageHref } from '@/lib/host-routes'
import { HostPremiumCard } from './HostPremiumCard'
import { useHostPremium } from '@/hooks/useHostPremium'

export function HostListClient() {
  const t = useTranslations('host')
  const { isHostPremium, loading: premiumLoading } = useHostPremium()
  const [items, setItems] = useState<CompetitionDocument[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (premiumLoading) return
    if (!isHostPremium) {
      setLoading(false)
      return
    }
    void hostListMyCompetitions()
      .then(setItems)
      .finally(() => setLoading(false))
  }, [isHostPremium, premiumLoading])

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-ivory">{t('hostHubTitle')}</h1>
        {isHostPremium && (
          <Link
            href="/host/new/"
            className="inline-flex items-center gap-1 text-sm font-semibold text-lime-yellow"
          >
            <Plus size={16} />
            {t('createCompetition')}
          </Link>
        )}
      </div>

      {!isHostPremium && !premiumLoading && <HostPremiumCard />}

      {loading && (
        <Loader2 className="animate-spin text-ivory/50 mx-auto block" />
      )}

      {isHostPremium && !loading && (
        <ul className="space-y-2">
          {items.map((c) => (
            <li key={c.competitionId}>
              <Link
                href={hostManageHref(c.competitionId)}
                className="block rounded-lg border border-ivory/15 p-4 hover:border-lime-yellow/40"
              >
                <p className="font-semibold text-ivory">{c.displayName}</p>
                <p className="text-xs text-ivory/50 capitalize">
                  {c.visibility} · {c.status}
                </p>
              </Link>
            </li>
          ))}
          {items.length === 0 && (
            <p className="text-sm text-ivory/50">{t('noHostedCompetitions')}</p>
          )}
        </ul>
      )}
    </div>
  )
}