'use client'

import { useEffect, useState } from 'react'
import { Loader2, Save, Send } from 'lucide-react'
import type { APIFootballFixture } from '@/lib/api-football'
import type { CompetitionDocument } from '@/types/competition'
import { HostFixturePicker } from './HostFixturePicker'
import {
  calculateLockFromFirstKickoff,
  DEFAULT_LOCK_MINUTES_BEFORE_KICKOFF,
} from '@/lib/gameweek-constants'
import { hostPublishGameweek, hostSaveGameweek } from '@/lib/host-competitions'
import { getGameweekById, getGameweekFixtures } from '@/lib/admin'

type HostGameweekEditorProps = {
  competition: CompetitionDocument
  gameweekId?: string
  onSuccess: (gameweekId: string) => void
  onCancel?: () => void
}

export function HostGameweekEditor({
  competition,
  gameweekId,
  onSuccess,
  onCancel,
}: HostGameweekEditorProps) {
  const isEditing = Boolean(gameweekId)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [lockAtLocal, setLockAtLocal] = useState('')
  const [selectedFixtures, setSelectedFixtures] = useState<APIFootballFixture[]>([])
  const [searchPool, setSearchPool] = useState<APIFootballFixture[]>([])
  const [loading, setLoading] = useState(false)
  const [loadingExisting, setLoadingExisting] = useState(isEditing)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!gameweekId) return
    async function load() {
      try {
        const gw = await getGameweekById(gameweekId!)
        if (!gw) {
          setError('Round not found')
          return
        }
        setName(gw.name)
        setDescription(gw.description || '')
        setStartDate(gw.startDate.toDate().toISOString().slice(0, 10))
        setEndDate(gw.endDate.toDate().toISOString().slice(0, 10))
        const lock = (gw.lockAt ?? gw.deadline).toDate()
        setLockAtLocal(new Date(lock.getTime() - lock.getTimezoneOffset() * 60000).toISOString().slice(0, 16))
        const fixtures = await getGameweekFixtures(gameweekId!)
        setSelectedFixtures(fixtures.map((f) => f.fixture))
      } catch {
        setError('Failed to load round')
      } finally {
        setLoadingExisting(false)
      }
    }
    void load()
  }, [gameweekId])

  useEffect(() => {
    if (lockAtLocal) return
    const pool = selectedFixtures.length ? selectedFixtures : searchPool
    const lock = calculateLockFromFirstKickoff(pool, DEFAULT_LOCK_MINUTES_BEFORE_KICKOFF)
    if (lock) {
      setLockAtLocal(
        new Date(lock.getTime() - lock.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
      )
    }
  }, [selectedFixtures, searchPool, lockAtLocal])

  const lockedLeague =
    competition.slateMode === 'league_assisted' ? competition.followedLeagueId : undefined

  async function saveDraft(publish: boolean) {
    if (!name.trim()) {
      setError('Round name is required')
      return
    }
    if (selectedFixtures.length < 1) {
      setError('Select at least one fixture')
      return
    }
    if (!startDate || !endDate || !lockAtLocal) {
      setError('Dates and pick lock are required')
      return
    }

    const startMs = new Date(`${startDate}T12:00:00`).getTime()
    const endMs = new Date(`${endDate}T23:59:00`).getTime()
    const lockMs = new Date(lockAtLocal).getTime()

    setLoading(true)
    setError(null)
    try {
      const { gameweekId: savedId } = await hostSaveGameweek({
        competitionId: competition.competitionId,
        gameweekId,
        name: name.trim(),
        description,
        startDateMs: startMs,
        endDateMs: endMs,
        lockAtMs: lockMs,
        fixtureIds: selectedFixtures.map((f) => f.fixture.id),
        fixtures: selectedFixtures,
      })
      if (publish) {
        await hostPublishGameweek(competition.competitionId, savedId)
      }
      onSuccess(savedId)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setLoading(false)
    }
  }

  if (loadingExisting) {
    return (
      <div className="flex items-center gap-2 text-ivory/70 py-8">
        <Loader2 className="animate-spin" />
        Loading round…
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div>
          <label className="block text-sm text-ivory/80 mb-1">Round name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
            placeholder="e.g. Matchday 12"
          />
        </div>
        <div>
          <label className="block text-sm text-ivory/80 mb-1">Description (optional)</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-sm text-ivory/80 mb-1">Start date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-sm text-ivory/80 mb-1">End date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
            />
          </div>
        </div>
        <div>
          <label className="block text-sm text-ivory/80 mb-1">Pick lock (local)</label>
          <input
            type="datetime-local"
            value={lockAtLocal}
            onChange={(e) => setLockAtLocal(e.target.value)}
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
          />
        </div>
      </div>

      <HostFixturePicker
        competitionId={competition.competitionId}
        lockedLeagueId={lockedLeague}
        fromDate={startDate}
        toDate={endDate}
        selectedFixtures={selectedFixtures}
        onSelectFixture={(f) => {
          if (selectedFixtures.length >= 10) return
          if (selectedFixtures.some((x) => x.fixture.id === f.fixture.id)) return
          setSelectedFixtures((prev) => [...prev, f])
        }}
        onDeselectFixture={(id) =>
          setSelectedFixtures((prev) => prev.filter((x) => x.fixture.id !== id))
        }
        onSearchResultsChange={setSearchPool}
      />

      {error && <p className="text-sm text-red-400">{error}</p>}

      <div className="flex flex-wrap gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg border border-ivory/20 text-ivory text-sm"
          >
            Cancel
          </button>
        )}
        <button
          type="button"
          disabled={loading}
          onClick={() => void saveDraft(false)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-ivory/15 text-ivory text-sm font-semibold disabled:opacity-60"
        >
          {loading ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
          Save draft
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void saveDraft(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-lime-yellow text-midnight-violet text-sm font-semibold disabled:opacity-60"
        >
          {loading ? <Loader2 className="animate-spin" size={16} /> : <Send size={16} />}
          Publish round
        </button>
      </div>
    </div>
  )
}