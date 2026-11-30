'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useMessages, useTranslations } from 'next-intl'
import { Copy, Share2 } from 'lucide-react'
import type { MatchCardData } from '@/types/dashboard'
import type { GameweekDisplayPhase } from '@/lib/gameweek-display-phase'
import { useLanguage } from '@/lib/LanguageProvider'
import { intlLocaleForAppLocale } from '@/lib/locale-format'
import { useUserProfile } from '@/lib/UserProfileProvider'
import {
  buildGameweekShareMessage,
  getShareCopyFromMessages,
  resolveShareStage,
  SHARE_STAGE_VARIANTS,
} from '@/lib/gameweek-share'

const TAP_MIN_H = 'min-h-[44px]'

export interface GameweekShareSectionProps {
  fixtures: MatchCardData[]
  phase: GameweekDisplayPhase
  hasAnyPicks: boolean
  lockAt?: Date | null
  competitionName: string
  weekName: string
  gameweekId: string
  joinCode?: string | null
  useJoinLink?: boolean
}

export function GameweekShareSection({
  fixtures,
  phase,
  hasAnyPicks,
  lockAt,
  competitionName,
  weekName,
  gameweekId,
  joinCode,
  useJoinLink = false,
}: GameweekShareSectionProps) {
  const t = useTranslations('gwShare')
  const messages = useMessages()
  const { locale } = useLanguage()
  const { profile } = useUserProfile()
  const intlLocale = intlLocaleForAppLocale(locale)

  const [variantIndex] = useState(() => {
    const stage = resolveShareStage(phase, hasAnyPicks)
    const count = SHARE_STAGE_VARIANTS[stage] ?? 1
    return Math.floor(Math.random() * count)
  })
  const [draftText, setDraftText] = useState('')
  const [copyToast, setCopyToast] = useState<'success' | 'error' | null>(null)

  const copy = useMemo(
    () => getShareCopyFromMessages(messages as Record<string, unknown>),
    [messages]
  )

  const baselineMessage = useMemo(
    () =>
      buildGameweekShareMessage({
        fixtures,
        phase,
        hasPicks: hasAnyPicks,
        lockAt: lockAt ?? undefined,
        weekName,
        competitionName,
        variantIndex,
        copy,
        locale,
        intlLocale,
        gameweekId,
        referralCode: profile?.referralCode ?? null,
        joinCode,
        useJoinLink,
        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }),
    [
      fixtures,
      phase,
      hasAnyPicks,
      lockAt,
      weekName,
      competitionName,
      variantIndex,
      copy,
      locale,
      intlLocale,
      gameweekId,
      profile?.referralCode,
      joinCode,
      useJoinLink,
    ]
  )

  useEffect(() => {
    setDraftText(baselineMessage)
  }, [baselineMessage])

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(draftText)
      setCopyToast('success')
    } catch {
      setCopyToast('error')
    }
    window.setTimeout(() => setCopyToast(null), 2500)
  }, [draftText])

  const handleNativeShare = useCallback(async () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      await handleCopy()
      return
    }
    try {
      const lines = draftText.trim().split('\n')
      const url = lines.at(-1)?.trim() ?? ''
      const body = lines.slice(0, -1).join('\n').trim()
      await navigator.share({
        title: t('shareTitle'),
        text: body || draftText,
        ...(url.startsWith('http') ? { url } : {}),
      })
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') return
      await handleCopy()
    }
  }, [draftText, handleCopy, t])

  return (
    <section className="rounded-xl border border-lime-yellow/25 bg-lime-yellow/5 p-4">
      <h3 className="text-sm font-black uppercase tracking-wide text-lime-yellow">
        {t('sectionTitle')}
      </h3>
      <p className="mt-1 text-xs text-ivory/70">{t('sectionHint')}</p>

      <label htmlFor="gw-share-preview" className="mt-3 block text-xs font-semibold text-ivory/80">
        {t('previewLabel')}
      </label>
      <textarea
        id="gw-share-preview"
        value={draftText}
        onChange={(e) => setDraftText(e.target.value)}
        rows={5}
        className="mt-1.5 w-full resize-y rounded-lg border border-ivory/20 bg-midnight-violet/80 px-3 py-2.5 text-sm text-ivory placeholder:text-ivory/40 focus:border-lime-yellow/60 focus:outline-none focus:ring-2 focus:ring-lime-yellow/30"
      />

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={`inline-flex min-w-[min(100%,12rem)] flex-1 items-center justify-center gap-2 rounded-lg bg-lime-yellow px-3 py-2.5 text-sm font-bold text-midnight-violet hover:bg-lime-yellow/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ivory/50 ${TAP_MIN_H}`}
          onClick={() => void handleNativeShare()}
        >
          <Share2 className="h-4 w-4" aria-hidden />
          {t('shareNative')}
        </button>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={`inline-flex min-w-[min(100%,12rem)] flex-1 items-center justify-center gap-2 rounded-lg border border-ivory/25 px-3 py-2.5 text-sm font-semibold text-ivory hover:bg-ivory/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-lime-yellow/50 ${TAP_MIN_H}`}
        >
          <Copy className="h-4 w-4" aria-hidden />
          {t('copy')}
        </button>
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {copyToast === 'success' ? t('copySuccess') : copyToast === 'error' ? t('copyError') : ''}
      </p>
      {copyToast === 'error' ? (
        <p className="mt-2 text-xs text-cinnabar" role="status">
          {t('copyError')}
        </p>
      ) : null}
    </section>
  )
}