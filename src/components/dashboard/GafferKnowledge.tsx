'use client'

import { useTranslations } from 'next-intl'
import type { GafferWinProbabilities } from '@/lib/match-card-display'
import {
  formatDecimalOddsDisplay,
  hasDisplayableMarketOdds,
} from '@/lib/market-odds'
import { crowdStatsToPercents, type CrowdPickStats } from '@/lib/crowd-picks'
import type { MarketOddsSnapshot } from '@/types/dashboard'

interface GafferKnowledgeProps {
  whyText?: string
  marketOdds?: MarketOddsSnapshot
  crowdPickStats?: CrowdPickStats
  crowdPickPercents?: GafferWinProbabilities
  crowdPickCount?: number
}

function WinProbabilityBar({ probs }: { probs: GafferWinProbabilities }) {
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-midnight-violet/80 ring-1 ring-ivory/10">
      <div className="h-full bg-lime-yellow" style={{ width: `${probs.home}%` }} />
      <div className="h-full bg-gray-500" style={{ width: `${probs.draw}%` }} />
      <div className="h-full bg-amber-glow" style={{ width: `${probs.away}%` }} />
    </div>
  )
}

function PickDistributionSection({
  title,
  titleClassName,
  probs,
  subtitle,
  decimalOdds,
}: {
  title: string
  titleClassName: string
  probs: GafferWinProbabilities
  subtitle?: string
  decimalOdds?: MarketOddsSnapshot['decimalOdds']
}) {
  const t = useTranslations('dashboard')

  const homeLabel = decimalOdds
    ? `${t('home')} ${formatDecimalOddsDisplay(decimalOdds.home)}`
    : t('home')
  const drawLabel = decimalOdds
    ? `${t('draw')} ${formatDecimalOddsDisplay(decimalOdds.draw)}`
    : t('draw')
  const awayLabel = decimalOdds
    ? `${t('away')} ${formatDecimalOddsDisplay(decimalOdds.away)}`
    : t('away')

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-col items-center gap-0.5 text-center">
        <p
          className={`text-[8px] sm:text-[9px] font-semibold uppercase tracking-wide ${titleClassName}`}
        >
          {title}
        </p>
        {subtitle ? (
          <p className="text-[8px] text-ivory/45 min-w-0 truncate">
            {subtitle}
          </p>
        ) : null}
      </div>
      <div className="grid grid-cols-3 items-center gap-1 text-[9px] sm:text-[10px] font-semibold uppercase">
        <span className="text-lime-yellow text-left">
          {homeLabel} ({probs.home}%)
        </span>
        <span className="text-gray-400 text-center">
          {drawLabel} ({probs.draw}%)
        </span>
        <span className="text-amber-glow text-right">
          {awayLabel} ({probs.away}%)
        </span>
      </div>
      <WinProbabilityBar probs={probs} />
    </div>
  )
}

export function GafferKnowledge({
  whyText,
  marketOdds,
  crowdPickStats,
  crowdPickPercents,
  crowdPickCount = 0,
}: GafferKnowledgeProps) {
  const t = useTranslations('dashboard')

  const marketSnapshot = hasDisplayableMarketOdds(marketOdds)
    ? marketOdds
    : undefined
  const marketPercents = marketSnapshot?.impliedPercents
  const showMarketBar = Boolean(marketPercents)
  const showCrowd = Boolean(crowdPickStats && crowdPickCount > 0)

  if (!whyText && !showMarketBar && !showCrowd) {
    return null
  }

  return (
    <div className="flex flex-col gap-2.5">
      {showMarketBar && marketSnapshot && marketPercents ? (
        <PickDistributionSection
          title={t('marketOddsTitle')}
          titleClassName="text-ivory/80"
          probs={marketPercents}
          subtitle={t('marketOddsBookmaker', {
            bookmaker: marketSnapshot.bookmakerName,
          })}
          decimalOdds={marketSnapshot.decimalOdds}
        />
      ) : null}

      {showCrowd && crowdPickStats ? (
        <CrowdPickSection
          crowdPickStats={crowdPickStats}
          crowdPickPercents={crowdPickPercents}
          crowdPickCount={crowdPickCount}
        />
      ) : null}

      {whyText ? (
        <p className="text-xs text-ivory/75 leading-snug">{whyText}</p>
      ) : null}
    </div>
  )
}

function CrowdPickSection({
  crowdPickStats,
  crowdPickPercents,
  crowdPickCount,
}: {
  crowdPickStats: CrowdPickStats
  crowdPickPercents?: GafferWinProbabilities
  crowdPickCount: number
}) {
  const t = useTranslations('dashboard')
  const barPercents =
    crowdPickPercents ?? crowdStatsToPercents(crowdPickStats) ?? {
      home: 0,
      draw: 0,
      away: 0,
    }

  return (
    <div>
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-col items-center gap-0.5 text-center">
          <p className="text-[8px] sm:text-[9px] font-semibold uppercase tracking-wide text-ivory/70">
            {t('crowdPicksTitle')}
          </p>
          <p className="text-[8px] text-ivory/45 min-w-0 truncate">
            {t('crowdPicksSubtitle', { count: crowdPickCount })}
          </p>
        </div>
        <div className="grid grid-cols-3 items-center gap-1 text-[9px] sm:text-[10px] font-semibold uppercase">
          <span className="text-lime-yellow text-left">
            {t('home')} {crowdPickStats.home}
          </span>
          <span className="text-gray-400 text-center">
            {t('draw')} {crowdPickStats.draw}
          </span>
          <span className="text-amber-glow text-right">
            {t('away')} {crowdPickStats.away}
          </span>
        </div>
        <WinProbabilityBar probs={barPercents} />
      </div>
    </div>
  )
}
