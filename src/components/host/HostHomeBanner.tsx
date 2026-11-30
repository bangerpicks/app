'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useHostPremium } from '@/hooks/useHostPremium'

export function HostHomeBanner() {
  const t = useTranslations('host')
  const { isHostPremium, loading } = useHostPremium()

  if (loading) return null

  return (
    <div className="w-full max-w-5xl mx-auto">
      <Link
        href={isHostPremium ? '/host/' : '/host/new/'}
        className="block rounded-xl border border-ivory/15 bg-ivory/5 px-4 py-3 text-sm text-ivory hover:border-lime-yellow/40 transition-colors"
      >
        <span className="font-semibold text-lime-yellow">{t('homeBannerTitle')}</span>
        <span className="text-ivory/70"> — {t('homeBannerSubtitle')}</span>
      </Link>
    </div>
  )
}