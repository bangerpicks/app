'use client'

import { useTranslations } from 'next-intl'
import type { MatchCentreComparison } from '@/types/dashboard'
import { comparisonPercents } from '@/lib/match-centre.mjs'
import { MatchCentreBlock } from './MatchCentreSection'

function CompareDoughnut({
  label,
  pair,
}: {
  label: string
  pair: { home: string; away: string } | null
}) {
  const percents = comparisonPercents(pair)
  if (!pair || !percents) return null

  const radius = 16
  const circumference = 2 * Math.PI * radius
  const homeShare = percents.home / 100
  const homeLength = homeShare * circumference
  // Stroke starts at 12 o'clock. Home sits on the left, over a full away ring.
  const homeStart = (0.75 - homeShare / 2 + 1) % 1

  return (
    <div className="flex min-w-0 flex-col items-center gap-1.5">
      <svg viewBox="0 0 44 44" className="h-16 w-16" role="img" aria-label={`${label} ${percents.home}% ${percents.away}%`}>
        <g transform="rotate(-90 22 22)">
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            className={homeShare >= 1 ? 'stroke-lime-yellow' : 'stroke-amber-glow'}
            strokeWidth="6"
          />
          {homeLength > 0 && homeShare < 1 ? (
            <circle
              cx="22"
              cy="22"
              r={radius}
              fill="none"
              className="stroke-lime-yellow"
              strokeWidth="6"
              strokeDasharray={`${homeLength} ${circumference}`}
              strokeDashoffset={-homeStart * circumference}
            />
          ) : null}
        </g>
      </svg>
      <p className="flex w-16 justify-between text-[10px] font-semibold tabular-nums">
        <span className="text-lime-yellow">{percents.home}%</span>
        <span className="text-amber-glow">{percents.away}%</span>
      </p>
      <p className="text-center text-[10px] font-semibold uppercase tracking-wide text-ivory/50">{label}</p>
    </div>
  )
}

export function MatchHeadToHead({
  comparison,
  homeName,
  awayName,
}: {
  comparison: MatchCentreComparison
  homeName: string
  awayName: string
}) {
  const t = useTranslations('dashboard')
  const h2h = comparison.h2h
  if (!h2h || h2h.homeWins + h2h.draws + h2h.awayWins === 0) return null

  return (
    <MatchCentreBlock title={t('headToHead')}>
      <div className="grid grid-cols-3 items-end gap-2 text-center">
        <div className="min-w-0">
          <p className="text-lg font-semibold tabular-nums leading-none text-lime-yellow">{h2h.homeWins}</p>
          <p className="mt-1 truncate text-[10px] text-ivory/60">{homeName}</p>
        </div>
        <div className="min-w-0">
          <p className="text-lg font-semibold tabular-nums leading-none text-ivory">{h2h.draws}</p>
          <p className="mt-1 truncate text-[10px] text-ivory/60">{t('draw')}</p>
        </div>
        <div className="min-w-0">
          <p className="text-lg font-semibold tabular-nums leading-none text-amber-glow">{h2h.awayWins}</p>
          <p className="mt-1 truncate text-[10px] text-ivory/60">{awayName}</p>
        </div>
      </div>
    </MatchCentreBlock>
  )
}

export function MatchFormStats({ comparison }: { comparison: MatchCentreComparison }) {
  const t = useTranslations('dashboard')
  const hasBars = Boolean(comparison.form || comparison.attack || comparison.defence)
  if (!hasBars) return null

  return (
    <div className="grid grid-cols-3 items-start gap-2">
      <CompareDoughnut label={t('compareForm')} pair={comparison.form} />
      <CompareDoughnut label={t('compareAttack')} pair={comparison.attack} />
      <CompareDoughnut label={t('compareDefence')} pair={comparison.defence} />
    </div>
  )
}
