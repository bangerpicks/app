/**
 * Client-side gameweek hype share copy (pure, unit-tested).
 */

import { isMatchFinished } from './gameweek-match-preview.mjs'
import { getSiteOrigin } from './site-url.mjs'

/** @typedef {import('@/types/dashboard').MatchCardData} MatchCardData */
/** @typedef {import('@/lib/gameweek-display-phase').GameweekDisplayPhase} GameweekDisplayPhase */

const MARQUEE_KEYWORDS = [
  'derby',
  'clásico',
  'clasico',
  'classic',
  'rival',
  'title',
  'leader',
  'líder',
  'lider',
  'final',
  'relegation',
  'descenso',
]

/** @type {Record<string, number>} */
export const SHARE_STAGE_VARIANTS = {
  upcoming: 3,
  openNoPicks: 3,
  openPicked: 3,
  lockedLive: 3,
  completed: 3,
  generic: 1,
}

/** Maps internal stage id → gwShare JSON key prefix (exact casing). */
export const SHARE_STAGE_TEMPLATE_PREFIX = {
  upcoming: 'template_upcoming',
  openNoPicks: 'template_openNoPicks',
  openPicked: 'template_picked',
  lockedLive: 'template_locked',
  completed: 'template_completed',
  generic: 'template_fallback',
}

export const GW_SHARE_FALLBACK_KEY = 'template_fallback'

/**
 * @returns {string[]}
 */
export function listAllShareTemplateKeys() {
  /** @type {string[]} */
  const keys = [GW_SHARE_FALLBACK_KEY]
  for (const stage of Object.keys(SHARE_STAGE_VARIANTS)) {
    if (stage === 'generic') continue
    const prefix = SHARE_STAGE_TEMPLATE_PREFIX[stage]
    const count = SHARE_STAGE_VARIANTS[stage]
    for (let i = 0; i < count; i++) {
      keys.push(`${prefix}_${i}`)
    }
  }
  return keys
}

export const FORBIDDEN_PICK_PLACEHOLDERS = [
  '{pick}',
  '{prediction}',
  '{homePick}',
  '{awayPick}',
  '{userPick}',
]

/**
 * @param {GameweekDisplayPhase} phase
 * @param {boolean} hasPicks
 * @returns {keyof typeof SHARE_STAGE_VARIANTS}
 */
export function resolveShareStage(phase, hasPicks) {
  if (phase === 'UPCOMING') return 'upcoming'
  if (phase === 'OPEN' || phase === 'CLOSING_SOON') {
    return hasPicks ? 'openPicked' : 'openNoPicks'
  }
  if (phase === 'PICKS_LOCKED' || phase === 'LIVE' || phase === 'FINAL') {
    return 'lockedLive'
  }
  if (phase === 'COMPLETED') return 'completed'
  return 'generic'
}

/**
 * @param {keyof typeof SHARE_STAGE_VARIANTS} stage
 * @param {number} variantIndex
 */
export function templateKeyForStage(stage, variantIndex) {
  if (stage === 'generic') return GW_SHARE_FALLBACK_KEY
  const count = SHARE_STAGE_VARIANTS[stage] ?? 1
  const idx = ((variantIndex % count) + count) % count
  const prefix = SHARE_STAGE_TEMPLATE_PREFIX[stage] ?? GW_SHARE_FALLBACK_KEY
  return `${prefix}_${idx}`
}

/**
 * @param {Record<string, string>} copy
 * @param {string} templateKey
 */
export function resolveTemplateFromCopy(copy, templateKey) {
  const fallback =
    typeof copy[GW_SHARE_FALLBACK_KEY] === 'string' && copy[GW_SHARE_FALLBACK_KEY].trim()
      ? copy[GW_SHARE_FALLBACK_KEY]
      : ''
  const candidate = copy[templateKey]
  if (typeof candidate !== 'string' || !candidate.trim()) return fallback
  if (candidate.startsWith('gwShare.')) return fallback
  if (candidate === templateKey) return fallback
  return candidate
}

/**
 * Build template copy from loaded next-intl messages (bypasses dynamic t() key misses).
 * @param {Record<string, unknown>} messages
 * @param {string} [namespace]
 */
export function getShareCopyFromMessages(messages, namespace = 'gwShare') {
  const gw =
    messages && typeof messages[namespace] === 'object' && messages[namespace] !== null
      ? /** @type {Record<string, string>} */ (messages[namespace])
      : {}
  const rawFallback = gw[GW_SHARE_FALLBACK_KEY]
  const fallback = typeof rawFallback === 'string' ? rawFallback : ''
  /** @type {Record<string, string>} */
  const copy = { [GW_SHARE_FALLBACK_KEY]: fallback }
  for (const key of listAllShareTemplateKeys()) {
    if (key === GW_SHARE_FALLBACK_KEY) continue
    const val = gw[key]
    copy[key] =
      typeof val === 'string' && val.trim() && !val.startsWith('gwShare.') ? val : fallback
  }
  return copy
}

/**
 * @param {string} locale
 */
function editorialTextForLocale(match, locale) {
  const es = match.whyItMatters_esMX?.trim()
  const en = match.whyItMatters?.trim()
  if (locale === 'es-MX' && es) return es
  if (en) return en
  if (es) return es
  return ''
}

/**
 * @param {MatchCardData['marketOdds']} marketOdds
 * @returns {number | null} lower = closer (home vs away)
 */
function devigHomeAwayPercentGap(marketOdds) {
  const dec = marketOdds?.decimalOdds
  if (!dec) return null
  const { home, draw, away } = dec
  if (![home, draw, away].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 1)) {
    return null
  }
  const invHome = 1 / home
  const invDraw = 1 / draw
  const invAway = 1 / away
  const sum = invHome + invDraw + invAway
  if (!Number.isFinite(sum) || sum <= 0) return null
  const homePct = (invHome / sum) * 100
  const awayPct = (invAway / sum) * 100
  return Math.abs(homePct - awayPct)
}

/**
 * @param {string} text
 */
function marqueeKeywordScore(text) {
  const lower = text.toLowerCase()
  let score = 0
  for (const word of MARQUEE_KEYWORDS) {
    if (lower.includes(word)) score += 8
  }
  return score
}

/**
 * @param {MatchCardData} match
 * @param {string} locale
 */
export function scoreHeadlineFixture(match, locale) {
  let score = 0
  const editorial = editorialTextForLocale(match, locale)
  score += marqueeKeywordScore(editorial)

  const gap = devigHomeAwayPercentGap(match.marketOdds)
  if (gap != null) {
    if (gap <= 8) score += 30
    else if (gap <= 15) score += 22
    else if (gap <= 25) score += 12
    else if (gap <= 35) score += 6
  }

  const homePos = match.homeTeam?.position
  const awayPos = match.awayTeam?.position
  if (
    typeof homePos === 'number' &&
    typeof awayPos === 'number' &&
    homePos > 0 &&
    awayPos > 0
  ) {
    if (homePos <= 6 && awayPos <= 6) score += 20
    else if (homePos <= 10 && awayPos <= 10) score += 10
  }

  if (!isMatchFinished(match.matchStatus)) {
    score += 1000
  }

  return score
}

/**
 * @param {MatchCardData[]} fixtures
 * @param {string} [locale]
 * @returns {MatchCardData | null}
 */
export function pickHeadlineFixture(fixtures, locale = 'en') {
  if (!fixtures?.length) return null

  const sorted = [...fixtures].sort((a, b) => {
    const ta = a.date instanceof Date ? a.date.getTime() : new Date(a.date).getTime()
    const tb = b.date instanceof Date ? b.date.getTime() : new Date(b.date).getTime()
    return ta - tb
  })

  let best = sorted[0]
  let bestScore = scoreHeadlineFixture(best, locale)

  for (const m of sorted) {
    const s = scoreHeadlineFixture(m, locale)
    if (s > bestScore) {
      best = m
      bestScore = s
    } else if (s === bestScore) {
      const tBest = best.date instanceof Date ? best.date.getTime() : new Date(best.date).getTime()
      const tCur = m.date instanceof Date ? m.date.getTime() : new Date(m.date).getTime()
      if (tCur < tBest) best = m
    }
  }

  return best
}

/**
 * @param {Date | string | number} lockAt
 * @param {string} intlLocale
 */
export function formatGameweekShareLockTime(lockAt, intlLocale) {
  const date = lockAt instanceof Date ? lockAt : new Date(lockAt)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(intlLocale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

/**
 * @param {string} template
 * @param {Record<string, string>} vars
 */
export function interpolateShareTemplate(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '')
}

/**
 * @param {{
 *   origin?: string
 *   gameweekId: string
 *   referralCode?: string | null
 *   joinCode?: string | null
 *   useJoinLink?: boolean
 * }} input
 */
export function buildGameweekShareUrl(input) {
  const origin = (input.origin ?? getSiteOrigin()).replace(/\/+$/, '')
  if (input.useJoinLink && input.joinCode) {
    const code = encodeURIComponent(String(input.joinCode).trim())
    return `${origin}/join/?code=${code}`
  }
  const params = new URLSearchParams()
  params.set('id', input.gameweekId)
  const ref = input.referralCode?.trim()
  if (ref) params.set('ref', ref)
  return `${origin}/picks/?${params.toString()}`
}

/**
 * @param {Record<string, string>} copy
 * @param {keyof typeof SHARE_STAGE_VARIANTS} stage
 */
export function listTemplateKeysForStage(stage) {
  if (stage === 'generic') return [GW_SHARE_FALLBACK_KEY]
  const count = SHARE_STAGE_VARIANTS[stage] ?? 1
  const prefix = SHARE_STAGE_TEMPLATE_PREFIX[stage]
  return Array.from({ length: count }, (_, i) => `${prefix}_${i}`)
}

/**
 * @typedef {object} BuildGameweekShareMessageInput
 * @property {MatchCardData[]} fixtures
 * @property {GameweekDisplayPhase} phase
 * @property {boolean} hasPicks
 * @property {Date | string | number | null | undefined} lockAt
 * @property {string} weekName
 * @property {string} competitionName
 * @property {number} variantIndex
 * @property {Record<string, string>} copy
 * @property {string} [locale]
 * @property {string} intlLocale
 * @property {string} [origin]
 * @property {string} gameweekId
 * @property {string | null | undefined} [referralCode]
 * @property {string | null | undefined} [joinCode]
 * @property {boolean} [useJoinLink]
 */

/**
 * @param {BuildGameweekShareMessageInput} input
 */
export function buildGameweekShareMessage(input) {
  const locale = input.locale ?? 'en'
  const stage = resolveShareStage(input.phase, input.hasPicks)
  const headline = pickHeadlineFixture(input.fixtures ?? [], locale)

  const stageToUse = !input.fixtures?.length ? 'generic' : stage

  const templateKey = templateKeyForStage(stageToUse, input.variantIndex)
  const template = resolveTemplateFromCopy(input.copy, templateKey)

  const vars = {
    home: headline?.homeTeam?.name ?? '',
    away: headline?.awayTeam?.name ?? '',
    week: input.weekName,
    competition: input.competitionName,
    lock: input.lockAt
      ? formatGameweekShareLockTime(input.lockAt, input.intlLocale)
      : '',
  }

  const body = interpolateShareTemplate(template, vars).trim()
  const link = buildGameweekShareUrl({
    origin: input.origin,
    gameweekId: input.gameweekId,
    referralCode: input.referralCode,
    joinCode: input.joinCode,
    useJoinLink: input.useJoinLink,
  })

  return `${body}\n${link}`
}

/**
 * @param {Record<string, string>} copy
 */
export function assertShareTemplatesExcludePickPlaceholders(copy) {
  const keys = Object.keys(copy).filter((k) => k.startsWith('template_'))
  for (const key of keys) {
    const value = copy[key] ?? ''
    for (const forbidden of FORBIDDEN_PICK_PLACEHOLDERS) {
      if (value.includes(forbidden)) {
        throw new Error(`Template ${key} contains forbidden placeholder ${forbidden}`)
      }
    }
  }
}