'use client'

import Image from 'next/image'
import { useTranslations } from 'next-intl'
import type { MatchCentre, MatchCentreAbsence } from '@/types/dashboard'
import { sortAbsences } from '@/lib/match-centre.mjs'
import { MatchCentreBlock } from './MatchCentreSection'

function AbsenceList({ absences }: { absences: MatchCentreAbsence[] }) {
  const t = useTranslations('dashboard')
  if (absences.length === 0) return null
  return (
    <ul className="flex flex-col gap-1.5 min-w-0">
      {sortAbsences(absences).map((absence: MatchCentreAbsence) => {
        const missing = absence.type === 'Missing Fixture'
        return (
          <li key={absence.playerId} className="flex items-center gap-1.5 min-w-0">
            {absence.photo ? (
              <Image
                src={absence.photo}
                alt=""
                width={16}
                height={16}
                className="h-4 w-4 rounded-full object-cover shrink-0"
              />
            ) : null}
            <span className="min-w-0">
              <span className={`block truncate text-[11px] font-semibold ${missing ? 'text-cinnabar' : 'text-ivory/45'}`}>
                {absence.name}
              </span>
              <span className="block truncate text-[9px] text-ivory/45">
                {missing ? t('absenceMissing') : t('absenceQuestionable')}
                {absence.reason ? ` · ${absence.reason}` : ''}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function MatchTeamNews({
  absences,
}: {
  absences: NonNullable<MatchCentre['absences']>
}) {
  const t = useTranslations('dashboard')
  const empty = absences.home.length === 0 && absences.away.length === 0

  return (
    <MatchCentreBlock title={t('teamNews')}>
      {empty ? (
        <p className="text-[11px] text-ivory/55">{t('noAbsences')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <AbsenceList absences={absences.home} />
          <AbsenceList absences={absences.away} />
        </div>
      )}
    </MatchCentreBlock>
  )
}
