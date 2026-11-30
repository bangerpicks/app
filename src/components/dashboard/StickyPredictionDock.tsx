'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { PredictionButtons } from './PredictionButtons'
import type { Prediction } from '@/types/dashboard'

interface StickyPredictionDockProps {
  homeTeamName: string
  awayTeamName: string
  selected?: Prediction | null
  onSelect: (prediction: Prediction) => void
  disabled?: boolean
}

export function StickyPredictionDock({
  homeTeamName,
  awayTeamName,
  selected,
  onSelect,
  disabled = false,
}: StickyPredictionDockProps) {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const dock = (
    <div
      className="fixed inset-x-0 z-[95] pointer-events-none bottom-[calc(var(--bottom-nav-height)+env(safe-area-inset-bottom,0px))] lg:bottom-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]"
      role="region"
      aria-label="Match prediction"
    >
      <div className="pointer-events-auto mx-auto w-full max-w-2xl border-t border-ivory/15 bg-midnight-violet px-4 sm:px-5 py-2.5">
        <PredictionButtons
          homeTeamName={homeTeamName}
          awayTeamName={awayTeamName}
          selected={selected}
          onSelect={onSelect}
          disabled={disabled}
        />
      </div>
    </div>
  )

  if (!mounted) {
    return null
  }

  return createPortal(dock, document.body)
}