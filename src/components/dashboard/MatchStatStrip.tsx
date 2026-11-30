'use client'

import { useTranslations } from 'next-intl'
import type { MatchCentre } from '@/types/dashboard'
import { possessionPercent, statStripRows } from '@/lib/match-centre.mjs'

export function MatchStatStrip({
  statistics,
}: {
  statistics: NonNullable<MatchCentre['statistics']>
}) {
  const t = useTranslations('dashboard')
  const homePossession = possessionPercent(statistics.home.possession)
  const awayPossession = possessionPercent(statistics.away.possession)
  const rows = statStripRows(statistics) as Array<{
    field: string
    labelKey: string
    home: number | string
    away: number | string
  }>
  const labels: Record<string, string> = {
    statShotsOn: t('statShotsOn'),
    statShots: t('statShots'),
    statCorners: t('statCorners'),
    statFouls: t('statFouls'),
    statYellow: t('statYellow'),
    statRed: t('statRed'),
  }
  const showPossession = homePossession != null || awayPossession != null

  if (!showPossession && rows.length === 0) return null

  const homeWidth = homePossession ?? (awayPossession != null ? 100 - awayPossession : 50)

  return (
    <div className="flex flex-col gap-2">
      {showPossession ? (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px] font-semibold text-ivory/70">
            <span>{statistics.home.possession || '–'}</span>
            <span className="uppercase tracking-wide">{t('statPossession')}</span>
            <span>{statistics.away.possession || '–'}</span>
          </div>
          <div className="flex h-1.5 overflow-hidden rounded-full bg-ivory/10">
            <div className="h-full bg-lime-yellow" style={{ width: `${homeWidth}%` }} />
            <div className="h-full flex-1 bg-amber-glow" />
          </div>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
          {rows.map((row) => (
            <div key={row.field} className="flex flex-col items-center gap-0.5">
              <span className="text-[9px] uppercase tracking-wide text-ivory/45">{labels[row.labelKey]}</span>
              <span className="text-[11px] font-semibold text-ivory tabular-nums">
                <span className="text-lime-yellow">{row.home}</span>
                <span className="text-ivory/35"> · </span>
                <span className="text-amber-glow">{row.away}</span>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
