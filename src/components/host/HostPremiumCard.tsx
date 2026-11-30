'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Loader2, Sparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { claimHostPremium } from '@/lib/host-premium'
import { useHostPremium } from '@/hooks/useHostPremium'

type HostPremiumCardProps = {
  compact?: boolean
}

export function HostPremiumCard({ compact }: HostPremiumCardProps) {
  const t = useTranslations('host')
  const { isHostPremium, loading } = useHostPremium()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleClaim() {
    setBusy(true)
    setError(null)
    try {
      await claimHostPremium()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('claimError'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-ivory/60 text-sm">
        <Loader2 className="animate-spin" size={18} />
      </div>
    )
  }

  if (isHostPremium) {
    return (
      <div
        className={
          compact
            ? 'text-sm text-lime-yellow font-semibold'
            : 'rounded-xl border border-lime-yellow/30 bg-lime-yellow/10 p-4 space-y-3'
        }
      >
        {!compact && (
          <>
            <p className="font-bold text-ivory flex items-center gap-2">
              <Sparkles size={18} className="text-lime-yellow" />
              {t('premiumActiveTitle')}
            </p>
            <p className="text-sm text-ivory/70">{t('premiumActiveDescription')}</p>
          </>
        )}
        <Link
          href="/host/"
          className="inline-flex items-center justify-center rounded-lg bg-lime-yellow text-midnight-violet font-semibold px-4 py-2 text-sm"
        >
          {t('manageCompetitions')}
        </Link>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-ivory/15 bg-midnight-violet/40 p-4 space-y-3">
      <p className="font-bold text-ivory flex items-center gap-2">
        <Sparkles size={18} className="text-lime-yellow" />
        {t('premiumTitle')}
      </p>
      <p className="text-sm text-ivory/70">{t('premiumDescription')}</p>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleClaim()}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-lime-yellow text-midnight-violet font-semibold px-4 py-2 text-sm disabled:opacity-60"
      >
        {busy && <Loader2 className="animate-spin" size={16} />}
        {t('claimPremium')}
      </button>
    </div>
  )
}