'use client'

import { useTranslations } from 'next-intl'

interface BottomNavLeaderboardTabIconProps {
  emphasized: boolean
}

/** Single W form chip — brand mark for the leaderboards bottom tab (lime bar). */
export function BottomNavLeaderboardTabIcon({
  emphasized,
}: BottomNavLeaderboardTabIconProps) {
  const t = useTranslations('dashboard')
  const letter = t('formResultWin')

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${
        emphasized ? 'opacity-100' : 'opacity-65'
      }`}
      aria-hidden
    >
      <span
        className={`flex h-7 w-7 items-center justify-center rounded-[5px] font-black leading-none sm:h-8 sm:w-8 ${
          emphasized
            ? 'bg-midnight-violet text-lime-yellow'
            : 'bg-midnight-violet/20 text-midnight-violet'
        }`}
      >
        <span className="text-xs sm:text-sm">{letter}</span>
      </span>
    </span>
  )
}