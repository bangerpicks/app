'use client'

import { useTranslations } from 'next-intl'
import type { MatchCentreEvent } from '@/types/dashboard'
import { formatEventMinute, isRedCard, isScoredGoal } from '@/lib/match-centre.mjs'
import { MatchCentreBlock } from './MatchCentreSection'

function eventLabel(event: MatchCentreEvent, penalty: string, ownGoal: string): string {
  const minute = formatEventMinute(event.minute, event.extra)
  const name = event.playerName || ''
  const detail =
    event.detail === 'Penalty' ? ` (${penalty})` : event.detail === 'Own Goal' ? ` (${ownGoal})` : ''
  return `${minute} ${name}${detail}`.trim()
}

export function MatchTimeline({ events }: { events: MatchCentreEvent[] }) {
  const t = useTranslations('dashboard')
  const main = events.filter((event) => isScoredGoal(event) || isRedCard(event))
  const subs = events.filter((event) => event.type === 'Subst')
  if (main.length === 0 && subs.length === 0) return null

  return (
    <MatchCentreBlock title={t('timeline')}>
      {main.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {main.map((event, index) => (
            <li key={`${event.type}-${event.minute}-${event.playerId}-${index}`} className="text-[11px] text-ivory/85">
              <span className={isRedCard(event) ? 'text-cinnabar' : 'text-ivory'}>
                {eventLabel(event, t('goalPenalty'), t('goalOwn'))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {subs.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-center text-[10px] font-semibold uppercase tracking-wide text-ivory/45">{t('substitutions')}</p>
          <ul className="flex flex-col gap-1">
            {subs.map((event, index) => (
              <li key={`sub-${event.minute}-${index}`} className="text-[11px] text-ivory/70">
                {eventLabel(event, t('goalPenalty'), t('goalOwn'))}
                {event.assistName ? ` → ${event.assistName}` : ''}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </MatchCentreBlock>
  )
}
