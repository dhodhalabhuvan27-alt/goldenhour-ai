import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEMO_DURATION_SECONDS, DEMO_PHASES } from '../data/simulation'
import type { DemoPhase } from '../types/goldenhour'

interface UseJudgeDemoOptions {
  onPhaseEnter: (phase: DemoPhase) => void
}

export function useJudgeDemo({ onPhaseEnter }: UseJudgeDemoOptions) {
  const [running, setRunning] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [completed, setCompleted] = useState(false)
  const lastPhaseIdRef = useRef<string | null>(null)
  const onPhaseEnterRef = useRef(onPhaseEnter)
  onPhaseEnterRef.current = onPhaseEnter

  const currentPhase = useMemo<DemoPhase>(() => {
    return (
      DEMO_PHASES.find(
        (p) => elapsedSec >= p.startSec && elapsedSec < p.endSec,
      ) ?? DEMO_PHASES[DEMO_PHASES.length - 1]
    )
  }, [elapsedSec])

  const start = useCallback(() => {
    setCompleted(false)
    setElapsedSec(0)
    lastPhaseIdRef.current = null
    setRunning(true)
  }, [])

  const pause = useCallback(() => {
    setRunning(false)
  }, [])

  const resume = useCallback(() => {
    if (elapsedSec >= DEMO_DURATION_SECONDS) {
      start()
      return
    }
    setRunning(true)
  }, [elapsedSec, start])

  const reset = useCallback(() => {
    setRunning(false)
    setCompleted(false)
    setElapsedSec(0)
    lastPhaseIdRef.current = null
  }, [])

  const jumpToPhase = useCallback((phaseId: string) => {
    const target = DEMO_PHASES.find((p) => p.id === phaseId)
    if (!target) return
    setCompleted(false)
    setElapsedSec(target.startSec)
    lastPhaseIdRef.current = target.id
    onPhaseEnterRef.current(target)
  }, [])

  useEffect(() => {
    if (!running) return
    if (lastPhaseIdRef.current !== currentPhase.id) {
      lastPhaseIdRef.current = currentPhase.id
      onPhaseEnterRef.current(currentPhase)
    }
  }, [running, currentPhase])

  useEffect(() => {
    if (!running) return
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = Math.min(DEMO_DURATION_SECONDS, +(prev + 0.25).toFixed(2))
        if (next >= DEMO_DURATION_SECONDS) {
          setRunning(false)
          setCompleted(true)
        }
        return next
      })
    }, 250)
    return () => window.clearInterval(interval)
  }, [running])

  const progressPct = Math.min(100, (elapsedSec / DEMO_DURATION_SECONDS) * 100)

  return {
    running,
    completed,
    elapsedSec,
    progressPct,
    currentPhase,
    phases: DEMO_PHASES,
    durationSec: DEMO_DURATION_SECONDS,
    start,
    pause,
    resume,
    reset,
    jumpToPhase,
  }
}
