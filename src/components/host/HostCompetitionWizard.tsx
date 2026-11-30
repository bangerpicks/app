'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import type { CompetitionSlateMode, CompetitionVisibility } from '@/types/competition'
import { getMajorLeagues } from '@/lib/api-football'
import { hostCreateCompetition } from '@/lib/host-competitions'
import { hostManageHref, hostRoundNewHref } from '@/lib/host-routes'
import { HostPremiumCard } from './HostPremiumCard'
import { useHostPremium } from '@/hooks/useHostPremium'

const STEPS = ['premium', 'basics', 'slate', 'privacy', 'done'] as const

export function HostCompetitionWizard() {
  const t = useTranslations('host')
  const router = useRouter()
  const { isHostPremium } = useHostPremium()
  const [step, setStep] = useState<number>(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [displayName, setDisplayName] = useState('')
  const [tagline, setTagline] = useState('')
  const [slateMode, setSlateMode] = useState<CompetitionSlateMode>('manual')
  const [followedLeagueId, setFollowedLeagueId] = useState<number | ''>('')
  const [visibility, setVisibility] = useState<CompetitionVisibility>('unlisted')
  const [joinCodeEnabled, setJoinCodeEnabled] = useState(true)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [createdJoinCode, setCreatedJoinCode] = useState<string | undefined>()

  const leagues = getMajorLeagues()
  const current = STEPS[step]

  async function handleCreate() {
    if (!displayName.trim()) {
      setError(t('nameRequired'))
      return
    }
    if (slateMode === 'league_assisted' && !followedLeagueId) {
      setError(t('leagueRequired'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { competitionId, joinCode } = await hostCreateCompetition({
        displayName: displayName.trim(),
        tagline: tagline.trim() || undefined,
        slateMode,
        followedLeagueId: typeof followedLeagueId === 'number' ? followedLeagueId : undefined,
        visibility,
        joinCodeEnabled,
      })
      setCreatedId(competitionId)
      setCreatedJoinCode(joinCode)
      setStep(STEPS.indexOf('done'))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('createError'))
    } finally {
      setBusy(false)
    }
  }

  function next() {
    if (current === 'basics' && !displayName.trim()) {
      setError(t('nameRequired'))
      return
    }
    if (current === 'slate' && slateMode === 'league_assisted' && !followedLeagueId) {
      setError(t('leagueRequired'))
      return
    }
    setError(null)
    if (current === 'privacy') {
      void handleCreate()
      return
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1))
  }

  function back() {
    setError(null)
    setStep((s) => Math.max(s - 1, 0))
  }

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div className="flex gap-1">
        {STEPS.map((s, i) => (
          <div
            key={s}
            className={`h-1 flex-1 rounded ${i <= step ? 'bg-lime-yellow' : 'bg-ivory/15'}`}
          />
        ))}
      </div>

      {current === 'premium' && (
        <section className="space-y-4">
          <h1 className="text-xl font-bold text-ivory">{t('wizardTitle')}</h1>
          <HostPremiumCard />
          {isHostPremium && (
            <p className="text-sm text-ivory/70">{t('wizardPremiumOk')}</p>
          )}
        </section>
      )}

      {current === 'basics' && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-ivory">{t('stepBasics')}</h2>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={t('competitionNamePlaceholder')}
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
          />
          <textarea
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            placeholder={t('taglinePlaceholder')}
            rows={2}
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
          />
        </section>
      )}

      {current === 'slate' && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-ivory">{t('stepSlate')}</h2>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-ivory cursor-pointer">
              <input
                type="radio"
                name="slate"
                checked={slateMode === 'manual'}
                onChange={() => setSlateMode('manual')}
              />
              {t('slateManual')}
            </label>
            <label className="flex items-center gap-2 text-ivory cursor-pointer">
              <input
                type="radio"
                name="slate"
                checked={slateMode === 'league_assisted'}
                onChange={() => setSlateMode('league_assisted')}
              />
              {t('slateLeagueAssisted')}
            </label>
          </div>
          {slateMode === 'league_assisted' && (
            <select
              value={followedLeagueId}
              onChange={(e) =>
                setFollowedLeagueId(e.target.value ? Number(e.target.value) : '')
              }
              className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
            >
              <option value="">{t('selectLeague')}</option>
              {leagues.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </section>
      )}

      {current === 'privacy' && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-ivory">{t('stepPrivacy')}</h2>
          <label className="flex items-center gap-2 text-ivory">
            <input
              type="radio"
              checked={visibility === 'unlisted'}
              onChange={() => setVisibility('unlisted')}
            />
            {t('visibilityUnlisted')}
          </label>
          <label className="flex items-center gap-2 text-ivory">
            <input
              type="radio"
              checked={visibility === 'public'}
              onChange={() => setVisibility('public')}
            />
            {t('visibilityPublic')}
          </label>
          <label className="flex items-center gap-2 text-ivory text-sm">
            <input
              type="checkbox"
              checked={joinCodeEnabled}
              onChange={(e) => setJoinCodeEnabled(e.target.checked)}
            />
            {t('enableJoinCode')}
          </label>
        </section>
      )}

      {current === 'done' && createdId && (
        <section className="space-y-4">
          <h2 className="text-lg font-bold text-ivory">{t('createSuccess')}</h2>
          {createdJoinCode && (
            <p className="text-sm text-ivory/80">
              {t('joinCode')}: <span className="font-mono text-lime-yellow">{createdJoinCode}</span>
            </p>
          )}
          <button
            type="button"
            onClick={() => router.push(hostManageHref(createdId))}
            className="w-full rounded-lg bg-lime-yellow text-midnight-violet font-semibold py-2"
          >
            {t('openManageHub')}
          </button>
          <button
            type="button"
            onClick={() => router.push(hostRoundNewHref(createdId))}
            className="w-full rounded-lg border border-ivory/20 text-ivory py-2 text-sm"
          >
            {t('createFirstRound')}
          </button>
        </section>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}

      {current !== 'done' && (
        <div className="flex justify-between gap-2">
          <button
            type="button"
            onClick={back}
            disabled={step === 0 || busy}
            className="inline-flex items-center gap-1 px-3 py-2 text-sm text-ivory/80 disabled:opacity-40"
          >
            <ChevronLeft size={18} />
            {t('back')}
          </button>
          <button
            type="button"
            onClick={next}
            disabled={
              busy ||
              (current === 'premium' && !isHostPremium) ||
              (current === 'privacy' && !isHostPremium)
            }
            className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-lime-yellow text-midnight-violet font-semibold text-sm disabled:opacity-50"
          >
            {busy && <Loader2 className="animate-spin" size={16} />}
            {current === 'privacy' ? t('createCompetition') : t('next')}
            {current !== 'privacy' && <ChevronRight size={18} />}
          </button>
        </div>
      )}
    </div>
  )
}