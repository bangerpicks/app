'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import type { CompetitionDocument } from '@/types/competition'
import { getSiteOrigin } from '@/lib/site-url'

type HostSharePanelProps = {
  competition: CompetitionDocument
}

export function HostSharePanel({ competition }: HostSharePanelProps) {
  const t = useTranslations('host')
  const joinPath = useMemo(() => {
    if (competition.joinCodeEnabled && competition.joinCode) {
      return `${getSiteOrigin()}/join/?code=${encodeURIComponent(competition.joinCode)}`
    }
    return `${getSiteOrigin()}/discover/`
  }, [competition.joinCode, competition.joinCodeEnabled])

  return (
    <div className="rounded-xl border border-ivory/15 p-4 space-y-2">
      <p className="font-semibold text-ivory">{t('shareTitle')}</p>
      {competition.joinCodeEnabled && competition.joinCode && (
        <p className="text-sm text-ivory/80">
          {t('joinCode')}: <span className="font-mono text-lime-yellow">{competition.joinCode}</span>
        </p>
      )}
      <p className="text-xs text-ivory/50 break-all">{joinPath}</p>
    </div>
  )
}