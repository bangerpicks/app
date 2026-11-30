'use client'

import { useTranslations } from 'next-intl'
import type { MatchCentre, MatchCentreLineupSide, MatchCentrePlayer } from '@/types/dashboard'
import { lineupRows } from '@/lib/match-centre.mjs'
import { MatchCentreBlock } from './MatchCentreSection'

function formationLines(formation: string): number[] {
  return formation
    .split('-')
    .map((part) => Number(part))
    .filter((count) => Number.isInteger(count) && count > 0 && count <= 6)
}

function FormationStand({
  formation,
  tone,
}: {
  formation: string | null
  tone: 'home' | 'away'
}) {
  if (!formation) {
    return <p className="min-w-0 flex-1 text-center text-sm font-semibold text-white/40">—</p>
  }

  const lines = formationLines(formation)
  if (lines.length === 0) {
    return (
      <p className="min-w-0 flex-1 text-center text-sm font-semibold tabular-nums text-white">{formation}</p>
    )
  }

  const dot = tone === 'home' ? 'bg-lime-yellow' : 'bg-amber-glow'
  const rows = [...lines].reverse()

  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
      <div className="flex flex-col items-center gap-[3px]" aria-hidden>
        {rows.map((count, rowIndex) => (
          <div key={`${rowIndex}-${count}`} className="flex items-center justify-center gap-[5px]">
            {Array.from({ length: count }, (_, dotIndex) => (
              <span key={dotIndex} className={`h-[7px] w-[7px] rounded-full ${dot}`} />
            ))}
          </div>
        ))}
        <span className={`h-[7px] w-[7px] rounded-full ${dot}`} />
      </div>
      <p className="text-[10px] font-semibold tabular-nums text-white/75">{formation}</p>
    </div>
  )
}

function shortName(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts[parts.length - 1] || name
}

function SideSheet({
  side,
  tone,
}: {
  side: MatchCentreLineupSide
  tone: 'home' | 'away'
}) {
  const t = useTranslations('dashboard')
  const rows = lineupRows(side.startXI)
  const chip =
    tone === 'home' ? 'bg-lime-yellow/15 text-lime-yellow' : 'bg-amber-glow/15 text-amber-glow'

  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <p className="text-[10px] font-semibold text-ivory/80 truncate">
        {[side.formation, side.coach].filter(Boolean).join(' · ')}
      </p>
      <div className="flex flex-col gap-1">
        {rows.map((row) => (
          <div key={row.row} className="flex justify-center gap-1 flex-wrap">
            {row.players.map((player: MatchCentrePlayer) => (
              <span
                key={player.id}
                className={`max-w-[88px] truncate rounded px-1 py-0.5 text-[9px] font-semibold ${chip}`}
                title={player.name}
              >
                {player.number != null ? `${player.number} ` : ''}
                {shortName(player.name)}
              </span>
            ))}
          </div>
        ))}
      </div>
      {side.subs.length > 0 ? (
        <p className="text-[10px] leading-snug text-ivory/60">
          <span className="font-semibold uppercase tracking-wide text-ivory/45">{t('bench')} </span>
          {side.subs
            .map((player) => (player.number != null ? `${player.number} ${shortName(player.name)}` : shortName(player.name)))
            .join(', ')}
        </p>
      ) : null}
    </div>
  )
}

export function MatchLineups({
  lineups,
  formations,
}: {
  lineups: MatchCentre['lineups']
  formations: MatchCentre['formations']
}) {
  const t = useTranslations('dashboard')
  const confirmed = Boolean(lineups?.confirmed && lineups.home && lineups.away)
  const homeFormation = formations?.home || null
  const awayFormation = formations?.away || null

  if (!confirmed) {
    if (!homeFormation && !awayFormation) return null
    return (
      <div className="flex items-center gap-2.5">
        <FormationStand formation={homeFormation} tone="home" />
        <p className="min-w-0 flex-1 text-center text-[10px] font-semibold uppercase tracking-wider text-white/60 leading-tight">
          {t('lastFormation')}
        </p>
        <FormationStand formation={awayFormation} tone="away" />
      </div>
    )
  }

  return (
    <MatchCentreBlock title={t('confirmedXi')}>
      <div className="grid grid-cols-2 gap-3">
        <SideSheet side={lineups!.home!} tone="home" />
        <SideSheet side={lineups!.away!} tone="away" />
      </div>
    </MatchCentreBlock>
  )
}
