const EVENT_TYPES = new Set(['Goal', 'Card', 'Subst', 'Var'])
const HALFTIME_STATUSES = new Set(['2H', 'ET', 'BT', 'P', 'FT', 'AET', 'PEN'])
const STAT_STRIP_STATUSES = new Set(['LIVE', 'HT', 'FT', 'AET', 'PEN'])
const PRE_MATCH_STATUSES = new Set(['TBP', 'NS', 'TBD', 'PST'])
const FINISHED_STATUSES = new Set(['FT', 'AET', 'PEN'])

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readText(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed || null
}

function readNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readPlayer(value) {
  if (!isRecord(value) || typeof value.id !== 'number' || typeof value.name !== 'string') return null
  return {
    id: value.id,
    name: value.name,
    number: readNumber(value.number),
    pos: readText(value.pos),
    grid: readText(value.grid),
  }
}

function readPlayers(value) {
  if (!Array.isArray(value)) return []
  return value.map(readPlayer).filter(Boolean)
}

function readLineupSide(value) {
  if (!isRecord(value)) return null
  const startXI = readPlayers(value.startXI)
  const subs = readPlayers(value.subs)
  const formation = readText(value.formation)
  const coach = readText(value.coach)
  if (!formation && !coach && startXI.length === 0 && subs.length === 0) return null
  return { formation, coach, startXI, subs }
}

function readStatSide(value) {
  if (!isRecord(value)) return null
  const side = {
    possession: readText(value.possession),
    shotsOnGoal: readNumber(value.shotsOnGoal),
    totalShots: readNumber(value.totalShots),
    corners: readNumber(value.corners),
    fouls: readNumber(value.fouls),
    yellowCards: readNumber(value.yellowCards),
    redCards: readNumber(value.redCards),
  }
  return Object.values(side).some((item) => item != null) ? side : null
}

function readAbsence(value) {
  if (!isRecord(value)) return null
  if (value.type !== 'Missing Fixture' && value.type !== 'Questionable') return null
  if (typeof value.playerId !== 'number' || typeof value.name !== 'string') return null
  return {
    playerId: value.playerId,
    name: value.name,
    photo: typeof value.photo === 'string' ? value.photo : '',
    type: value.type,
    reason: readText(value.reason),
  }
}

function readPair(value) {
  if (!isRecord(value) || typeof value.home !== 'string' || typeof value.away !== 'string') return null
  return { home: value.home, away: value.away }
}

export function matchCentreFromFirestore(data) {
  if (!isRecord(data)) return null
  const events = Array.isArray(data.events)
    ? data.events
        .filter((event) => isRecord(event) && EVENT_TYPES.has(event.type))
        .map((event) => ({
          minute: readNumber(event.minute),
          extra: readNumber(event.extra),
          teamId: readNumber(event.teamId),
          type: event.type,
          detail: readText(event.detail),
          playerId: readNumber(event.playerId),
          playerName: readText(event.playerName),
          assistName: readText(event.assistName),
        }))
    : []

  const lineups = isRecord(data.lineups)
    ? {
        confirmed: data.lineups.confirmed === true,
        home: readLineupSide(data.lineups.home),
        away: readLineupSide(data.lineups.away),
      }
    : null

  const statistics = isRecord(data.statistics)
    ? {
        home: readStatSide(data.statistics.home),
        away: readStatSide(data.statistics.away),
      }
    : null
  const statisticsOrNull =
    statistics && (statistics.home || statistics.away)
      ? {
          home: statistics.home || emptyVisibleStats(),
          away: statistics.away || emptyVisibleStats(),
        }
      : null

  const absences = isRecord(data.absences)
    ? {
        home: Array.isArray(data.absences.home) ? data.absences.home.map(readAbsence).filter(Boolean) : [],
        away: Array.isArray(data.absences.away) ? data.absences.away.map(readAbsence).filter(Boolean) : [],
      }
    : null

  const comparison = isRecord(data.comparison)
    ? {
        form: readPair(data.comparison.form),
        attack: readPair(data.comparison.attack),
        defence: readPair(data.comparison.defence),
        h2h: isRecord(data.comparison.h2h)
          ? {
              homeWins: readNumber(data.comparison.h2h.homeWins) ?? 0,
              draws: readNumber(data.comparison.h2h.draws) ?? 0,
              awayWins: readNumber(data.comparison.h2h.awayWins) ?? 0,
            }
          : { homeWins: 0, draws: 0, awayWins: 0 },
      }
    : null

  const formations = isRecord(data.formations)
    ? {
        home: readText(data.formations.home),
        away: readText(data.formations.away),
      }
    : null

  if (!events.length && !lineups && !statisticsOrNull && !absences && !comparison && !formations) {
    return null
  }

  return {
    events,
    lineups,
    statistics: statisticsOrNull,
    absences,
    comparison,
    formations,
  }
}

function emptyVisibleStats() {
  return {
    possession: null,
    shotsOnGoal: null,
    totalShots: null,
    corners: null,
    fouls: null,
    yellowCards: null,
    redCards: null,
  }
}

export function shouldShowHalftimeScore(statusShort) {
  return HALFTIME_STATUSES.has(statusShort)
}

export function showMatchStatStrip(matchStatus) {
  return STAT_STRIP_STATUSES.has(matchStatus)
}

export function isPreMatchStatus(matchStatus) {
  return PRE_MATCH_STATUSES.has(matchStatus)
}

export function isFinishedMatchStatus(matchStatus) {
  return FINISHED_STATUSES.has(matchStatus)
}

export function formatEventMinute(minute, extra) {
  if (typeof minute !== 'number') return ''
  if (typeof extra === 'number' && extra > 0) return `${minute}+${extra}'`
  return `${minute}'`
}

export function isScoredGoal(event) {
  return Boolean(event && event.type === 'Goal' && event.detail !== 'Missed Penalty')
}

export function isRedCard(event) {
  return Boolean(event && event.type === 'Card' && typeof event.detail === 'string' && /red/i.test(event.detail))
}

export function lastGoalEvent(events) {
  if (!Array.isArray(events)) return null
  const goals = events.filter(isScoredGoal)
  return goals.length ? goals[goals.length - 1] : null
}

export function sortAbsences(list) {
  const rank = (type) => (type === 'Missing Fixture' ? 0 : 1)
  return [...(Array.isArray(list) ? list : [])].sort(
    (a, b) => rank(a.type) - rank(b.type) || String(a.name).localeCompare(String(b.name))
  )
}

export function possessionPercent(value) {
  if (typeof value !== 'string') return null
  const parsed = Number.parseInt(value, 10)
  if (!Number.isFinite(parsed)) return null
  return Math.max(0, Math.min(100, parsed))
}

export function lineupRows(players) {
  const buckets = new Map()
  for (const player of Array.isArray(players) ? players : []) {
    const [rowText, colText] = String(player.grid || '').split(':')
    const row = Number(rowText) || 0
    const col = Number(colText) || 0
    if (!buckets.has(row)) buckets.set(row, [])
    buckets.get(row).push({ ...player, col })
  }
  return [...buckets.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([row, rowPlayers]) => ({
      row,
      players: rowPlayers.sort((a, b) => a.col - b.col),
    }))
}

export function comparisonPercents(pair) {
  if (!pair) return null
  const home = possessionPercent(pair.home)
  const away = possessionPercent(pair.away)
  if (home == null || away == null) return null
  const total = home + away
  if (total <= 0) return null
  return {
    home: Math.round((home / total) * 100),
    away: Math.round((away / total) * 100),
  }
}

export function hasComparisonContent(comparison) {
  if (!comparison) return false
  if (comparison.form || comparison.attack || comparison.defence) return true
  const h2h = comparison.h2h
  return Boolean(h2h && (h2h.homeWins || h2h.draws || h2h.awayWins))
}

export function statStripRows(statistics) {
  if (!statistics) return []
  const fields = [
    ['shotsOnGoal', 'statShotsOn'],
    ['totalShots', 'statShots'],
    ['corners', 'statCorners'],
    ['fouls', 'statFouls'],
    ['yellowCards', 'statYellow'],
    ['redCards', 'statRed'],
  ]
  return fields
    .filter(([field]) => statistics.home?.[field] != null || statistics.away?.[field] != null)
    .map(([field, labelKey]) => ({
      field,
      labelKey,
      home: statistics.home?.[field] ?? '–',
      away: statistics.away?.[field] ?? '–',
    }))
}
