'use client'

import { useTranslations } from 'next-intl'
import { MapPin } from 'lucide-react'
import { MatchCardData, Prediction } from '@/types/dashboard'
import { TeamInfo } from './TeamInfo'
import { MatchStats } from './MatchStats'
import { PredictionButtons } from './PredictionButtons'
import { GafferKnowledge } from './GafferKnowledge'
import { MatchStatStrip } from './MatchStatStrip'
import { MatchLineups } from './MatchLineups'
import { MatchTeamNews } from './MatchTeamNews'
import { MatchTimeline } from './MatchTimeline'
import { MatchFormStats, MatchHeadToHead } from './MatchComparison'
import { MatchCentreBlock } from './MatchCentreSection'
import { useLanguage } from '@/lib/LanguageProvider'
import {
  formatMatchVenue,
  resolveWhyItMatters,
  type GafferWinProbabilities,
} from '@/lib/match-card-display'
import type { CrowdPickStats } from '@/lib/crowd-picks'
import { hasDisplayableMarketOdds } from '@/lib/market-odds'
import {
  formatMatchCardHeaderDate,
  formatMatchKickoffTime,
} from '@/lib/locale-format'
import {
  formatEventMinute,
  isFinishedMatchStatus,
  lastGoalEvent,
  shouldShowHalftimeScore,
  showMatchStatStrip,
} from '@/lib/match-centre.mjs'

interface MatchCardProps {
  match: MatchCardData
  userPrediction?: Prediction | null
  onPredictionSelect: (fixtureId: number, prediction: Prediction) => void
  disabled?: boolean
  /** When true, show prediction and result only (no buttons) */
  readOnly?: boolean
  crowdPickStats?: CrowdPickStats
  crowdPickPercents?: GafferWinProbabilities
  crowdPickCount?: number
  /** When `docked`, HOME/DRAW/AWAY render in StickyPredictionDock instead of inline. */
  predictionPlacement?: 'inline' | 'docked'
}

export function MatchCard({
  match,
  userPrediction,
  onPredictionSelect,
  disabled = false,
  readOnly = false,
  crowdPickStats,
  crowdPickPercents,
  crowdPickCount = 0,
  predictionPlacement = 'inline',
}: MatchCardProps) {
  const t = useTranslations('dashboard')
  const { locale } = useLanguage()

  const whyText = resolveWhyItMatters(
    match.whyItMatters,
    match.whyItMatters_esMX,
    locale
  )

  const venueLabel = formatMatchVenue(match.venue)
  const showFixtureInsights =
    Boolean(whyText) ||
    hasDisplayableMarketOdds(match.marketOdds) ||
    (crowdPickStats != null && crowdPickCount > 0)

  const handlePredictionSelect = (prediction: Prediction) => {
    if (!readOnly) onPredictionSelect(match.fixtureId, prediction)
  }

  const centerStatusLabel =
    match.matchStatus === 'LIVE'
      ? t('matchStatusLive')
      : formatMatchCardHeaderDate(match.date, locale)

  const liveClock = formatEventMinute(match.minute, match.stoppageTime)
  const centre = match.matchCentre
  const lastGoal = lastGoalEvent(centre?.events)
  const goalTicker =
    lastGoal && showMatchStatStrip(match.matchStatus)
      ? `${formatEventMinute(lastGoal.minute, lastGoal.extra)} ${lastGoal.playerName || ''}${
          lastGoal.detail === 'Penalty'
            ? ` (${t('goalPenalty')})`
            : lastGoal.detail === 'Own Goal'
              ? ` (${t('goalOwn')})`
              : ''
        }`.trim()
      : null
  const halftimeText =
    match.halftimeScore && shouldShowHalftimeScore(match.statusShort)
      ? t('halftimeScore', {
          home: match.halftimeScore.home,
          away: match.halftimeScore.away,
        })
      : null
  const showStats = Boolean(centre?.statistics && showMatchStatStrip(match.matchStatus))
  const showFormStats = Boolean(
    centre?.comparison &&
      (centre.comparison.form || centre.comparison.attack || centre.comparison.defence)
  )

  return (
    <div className="w-full">
      {/* Match Info Header */}
      <div className="bg-ivory rounded-t-[10px] px-2 sm:px-2.5 py-1.5 flex flex-col gap-1 min-h-[35px]">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-1 sm:gap-2">
          <div className="min-w-0 text-left">
            <div className="text-[10px] sm:text-xs font-medium text-midnight-violet truncate">
              {match.league.name}
            </div>
            {match.round ? (
              <div className="text-[9px] font-medium text-midnight-violet/70 truncate">{match.round}</div>
            ) : null}
          </div>
          <div className="text-[10px] sm:text-xs font-medium text-midnight-violet text-center truncate min-w-0 px-0.5">
            {centerStatusLabel}
          </div>
          <div className="text-[10px] sm:text-xs font-medium text-midnight-violet text-right truncate min-w-0 flex items-center justify-end gap-1.5">
          {match.matchStatus === 'HT' ? (
            <>
              <span>{t('matchStatusHt')}</span>
              <span
                className="w-1.5 h-1.5 rounded-full bg-cinnabar animate-pulse"
                style={{
                  boxShadow: '0 0 6px #ee4136',
                }}
              />
            </>
          ) : match.matchStatus === 'LIVE' ? (
            <>
              <span>{liveClock}</span>
              <span
                className="w-1.5 h-1.5 rounded-full bg-cinnabar animate-pulse"
                style={{
                  boxShadow: '0 0 6px #ee4136',
                }}
              />
            </>
          ) : isFinishedMatchStatus(match.matchStatus) ? (
            <span>{t('matchStatusFt')}</span>
          ) : (
            <span>{formatMatchKickoffTime(match.date, locale)}</span>
          )}
          </div>
        </div>
        {venueLabel ? (
          <div className="flex items-center justify-center gap-1 text-[9px] sm:text-[10px] font-normal text-midnight-violet/90 w-full min-w-0 px-1">
            <MapPin
              className="w-2.5 h-2.5 shrink-0 text-midnight-violet"
              strokeWidth={2.5}
              aria-hidden
            />
            <span className="text-center leading-tight line-clamp-2">{venueLabel}</span>
          </div>
        ) : null}
        {match.referee ? (
          <div className="text-center text-[9px] sm:text-[10px] font-normal text-midnight-violet/75 leading-tight">
            {t('referee', { name: match.referee })}
          </div>
        ) : null}
      </div>

      <div className="border border-ivory rounded-b-[10px] px-2.5 py-2.5 flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          {/* Home Team */}
          <TeamInfo team={match.homeTeam} />

          {/* Match Stats */}
          <MatchStats
            score={match.score}
            homePosition={match.homeTeam.position}
            awayPosition={match.awayTeam.position}
            isLive={match.matchStatus === 'LIVE' || match.matchStatus === 'HT'}
            halftimeText={halftimeText}
            goalTicker={goalTicker}
          />

          {/* Away Team */}
          <TeamInfo team={match.awayTeam} />
        </div>

        <MatchLineups
          lineups={centre?.lineups ?? null}
          formations={centre?.formations ?? null}
        />

        {centre?.absences ? <MatchTeamNews absences={centre.absences} /> : null}

        {centre?.comparison ? (
          <MatchHeadToHead
            comparison={centre.comparison}
            homeName={match.homeTeam.name}
            awayName={match.awayTeam.name}
          />
        ) : null}

        {showStats || showFormStats ? (
          <MatchCentreBlock title={t('matchStats')}>
            {showStats && centre?.statistics ? <MatchStatStrip statistics={centre.statistics} /> : null}
            {showFormStats && centre?.comparison ? <MatchFormStats comparison={centre.comparison} /> : null}
          </MatchCentreBlock>
        ) : null}

        {centre?.events?.length ? <MatchTimeline events={centre.events} /> : null}

        {showFixtureInsights ? (
          <GafferKnowledge
            whyText={whyText}
            marketOdds={match.marketOdds}
            crowdPickStats={crowdPickStats}
            crowdPickPercents={crowdPickPercents}
            crowdPickCount={crowdPickCount}
          />
        ) : null}

        {/* Prediction Buttons or read-only prediction */}
        {readOnly ? (
          <div className="flex items-center justify-center gap-2 py-1">
            {userPrediction ? (
              <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-1 rounded font-bold text-sm bg-ivory/20 text-ivory prediction-result-slot">
                {userPrediction}
              </span>
            ) : (
              <span className="text-ivory/50 text-sm">—</span>
            )}
          </div>
        ) : predictionPlacement === 'inline' ? (
          <PredictionButtons
            homeTeamName={match.homeTeam.name}
            awayTeamName={match.awayTeam.name}
            selected={userPrediction}
            onSelect={handlePredictionSelect}
            disabled={disabled}
          />
        ) : null}
      </div>
    </div>
  )
}
