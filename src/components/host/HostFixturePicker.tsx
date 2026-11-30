'use client'

import { useState } from 'react'
import type { APIFootballFixture } from '@/lib/api-football'
import { getMajorLeagues } from '@/lib/api-football'
import { hostSearchFixtures } from '@/lib/host-competitions'
import { FixtureCard } from '@/components/admin/FixtureCard'
import { SelectedFixtures } from '@/components/admin/SelectedFixtures'
import { Search, Loader2, AlertCircle } from 'lucide-react'

type HostFixturePickerProps = {
  competitionId?: string
  lockedLeagueId?: number
  onSelectFixture: (fixture: APIFootballFixture) => void
  onDeselectFixture: (fixtureId: number) => void
  selectedFixtures: APIFootballFixture[]
  fromDate: string
  toDate: string
  onSearchResultsChange?: (fixtures: APIFootballFixture[]) => void
  maxSelections?: number
}

export function HostFixturePicker({
  competitionId,
  lockedLeagueId,
  onSelectFixture,
  onDeselectFixture,
  selectedFixtures,
  fromDate,
  toDate,
  onSearchResultsChange,
  maxSelections = 10,
}: HostFixturePickerProps) {
  const majorLeagues = getMajorLeagues()
  const [selectedLeague, setSelectedLeague] = useState<number | ''>(lockedLeagueId ?? '')
  const [searchResults, setSearchResults] = useState<APIFootballFixture[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const leagueForSearch =
    typeof lockedLeagueId === 'number' ? lockedLeagueId : selectedLeague || undefined

  const handleSearch = async () => {
    if (!fromDate || !toDate) {
      setError('Set round start and end dates first')
      return
    }
    if (!leagueForSearch) {
      setError('Select a league to search fixtures in this date range')
      return
    }

    setLoading(true)
    setError(null)
    try {
      const results = await hostSearchFixtures({
        from: fromDate,
        to: toDate,
        competitionId,
        league: leagueForSearch,
        timezone: 'UTC',
      })
      const selectedIds = new Set(selectedFixtures.map((f) => f.fixture.id))
      const available = results.filter((f) => !selectedIds.has(f.fixture.id))
      setSearchResults(available)
      onSearchResultsChange?.(results)
      if (available.length === 0 && results.length === 0) {
        setError('No fixtures found. Try different dates or league.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <SelectedFixtures fixtures={selectedFixtures} onRemove={onDeselectFixture} />

      {!lockedLeagueId && (
        <div>
          <label className="block text-sm text-ivory/80 mb-1">League</label>
          <select
            value={selectedLeague}
            onChange={(e) =>
              setSelectedLeague(e.target.value ? Number(e.target.value) : '')
            }
            className="w-full rounded-lg bg-ivory/10 border border-ivory/20 text-ivory px-3 py-2"
          >
            <option value="">Select league</option>
            {majorLeagues.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.country})
              </option>
            ))}
          </select>
        </div>
      )}

      {typeof lockedLeagueId === 'number' && (
        <p className="text-sm text-ivory/60">
          Fixtures filtered to{' '}
          {majorLeagues.find((l) => l.id === lockedLeagueId)?.name ?? `League ${lockedLeagueId}`}
        </p>
      )}

      <button
        type="button"
        onClick={() => void handleSearch()}
        disabled={loading}
        className="flex items-center gap-2 rounded-lg bg-lime-yellow text-midnight-violet font-semibold px-4 py-2 text-sm disabled:opacity-60"
      >
        {loading ? <Loader2 className="animate-spin" size={16} /> : <Search size={16} />}
        Search fixtures
      </button>

      {error && (
        <p className="flex items-center gap-2 text-sm text-red-400">
          <AlertCircle size={16} />
          {error}
        </p>
      )}

      <div className="space-y-2 max-h-[420px] overflow-y-auto">
        {searchResults.map((fixture) => {
          const isSelected = selectedFixtures.some((f) => f.fixture.id === fixture.fixture.id)
          return (
            <FixtureCard
              key={fixture.fixture.id}
              fixture={fixture}
              isSelected={isSelected}
              onSelect={() => onSelectFixture(fixture)}
              onDeselect={() => onDeselectFixture(fixture.fixture.id)}
              disabled={!isSelected && selectedFixtures.length >= maxSelections}
            />
          )
        })}
      </div>
    </div>
  )
}