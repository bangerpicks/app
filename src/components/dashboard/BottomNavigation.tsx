'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useVisualViewportBottomInset } from '@/hooks/useVisualViewportBottomInset'
import { useTranslations } from 'next-intl'
import { ChevronLeftIcon as ChevronLeftSolidIcon } from '@heroicons/react/24/solid'
import { MY_GAMES_HOME_PATH } from '@/lib/app-routes'
import {
  mobileBottomNavItems,
  isDashboardNavItemActive,
  isDashboardBackNavRoute,
} from './dashboard-nav'
import { BottomNavProfileTabIcon } from './BottomNavProfileTabIcon'
import { BottomNavLeaderboardTabIcon } from './BottomNavLeaderboardTabIcon'

const PROFILE_TAB_HREF = '/profile/'
const RANKINGS_TAB_HREF = '/rankings/'

/** Shared geometry so custom icons, heroicons, and labels line up across tabs. */
const BOTTOM_NAV_ICON_SLOT =
  'flex h-7 w-full shrink-0 items-center justify-center sm:h-8'
const BOTTOM_NAV_LABEL_SLOT =
  'flex min-h-[2rem] w-full shrink-0 items-center justify-center px-px text-center'
const BOTTOM_NAV_LABEL_TEXT =
  'line-clamp-2 max-w-full text-[10px] font-semibold leading-[1.15] tracking-[0.3px] text-midnight-violet sm:text-[11px]'

export function BottomNavigation() {
  const pathname = usePathname()
  const t = useTranslations()
  const tPicks = useTranslations('picks')
  const dashboardTabAsBack = isDashboardBackNavRoute(pathname)
  const [mounted, setMounted] = useState(false)
  const viewportBottomInset = useVisualViewportBottomInset()

  useEffect(() => {
    setMounted(true)
    return () => {
      document.querySelectorAll('nav[data-bottom-nav]').forEach((node) => node.remove())
    }
  }, [])

  const nav = (
    <nav
      data-bottom-nav
      aria-label={t('common.mainNavAria')}
      className="fixed bottom-0 left-0 right-0 z-[120] h-[84px] bg-lime-yellow rounded-t-[10px] px-1 sm:px-2 pt-1.5 flex items-stretch justify-between gap-0.5 lg:hidden pointer-events-auto"
      style={{
        bottom: viewportBottomInset,
        paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom, 0px))',
      }}
    >
      {mobileBottomNavItems.map((item) => {
        const dashboardAsBack =
          dashboardTabAsBack && item.href === MY_GAMES_HOME_PATH
        const isActive =
          !dashboardAsBack && isDashboardNavItemActive(pathname, item.href)
        const Icon = dashboardAsBack
          ? ChevronLeftSolidIcon
          : isActive
            ? item.iconSolid
            : item.iconOutline
        const label = dashboardAsBack
          ? tPicks('backToDashboard')
          : t(item.labelKey)
        const emphasized = isActive || dashboardAsBack
        const isProfileTab = item.href === PROFILE_TAB_HREF
        const isRankingsTab = item.href === RANKINGS_TAB_HREF

        return (
          <Link
            key={item.href}
            href={item.href}
            className="flex min-h-0 flex-1 flex-col items-center touch-manipulation"
            aria-label={label}
            aria-current={isActive ? 'page' : undefined}
          >
            <div className={BOTTOM_NAV_ICON_SLOT}>
              {isProfileTab ? (
                <BottomNavProfileTabIcon
                  iconOutline={item.iconOutline}
                  iconSolid={item.iconSolid}
                  emphasized={emphasized}
                  isActive={isActive}
                />
              ) : isRankingsTab ? (
                <BottomNavLeaderboardTabIcon emphasized={emphasized} />
              ) : (
                <Icon
                  className={`h-7 w-7 shrink-0 text-midnight-violet sm:h-8 sm:w-8 ${
                    emphasized ? 'opacity-100' : 'opacity-65'
                  }`}
                  aria-hidden="true"
                />
              )}
            </div>
            <span className={BOTTOM_NAV_LABEL_SLOT}>
              <span
                className={`${BOTTOM_NAV_LABEL_TEXT} ${
                  emphasized ? 'font-bold' : ''
                }`}
              >
                {label}
              </span>
            </span>
          </Link>
        )
      })}
    </nav>
  )

  if (!mounted) {
    return null
  }

  return createPortal(nav, document.body)
}
