import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BASELINE_IMPACT,
  INITIAL_AMBULANCES,
  INITIAL_HOSPITALS,
  SCENARIO_PRESETS,
} from '../data/simulation'
import { evaluateLocal, reserveBedLocal } from '../engine/localEngine'
import type {
  AmbulanceUnit,
  ConnectionMode,
  EvaluateResponse,
  HospitalFacility,
  ImpactMetrics,
  LiveEvent,
  LiveTickPayload,
  MissionPhase,
  ReserveBedResponse,
  TelemetryInput,
  TelemetrySample,
} from '../types/goldenhour'

const WAVEFORM_POINTS = 34
const LOADING_DURATION_SEC = 12

function clockLabel(): string {
  const now = new Date()
  return [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join(':')
}

function resolveWsUrl(): string {
  const explicit = import.meta.env.VITE_WS_BASE_URL as string | undefined
  if (explicit) return `${explicit.replace(/\/$/, '')}/ws/live`
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${proto}//${window.location.host}/ws/live`
}

function buildInitialWaveform(telemetry: TelemetryInput): TelemetrySample[] {
  const samples: TelemetrySample[] = []
  const isCrash =
    telemetry.impact_g_force >= 6 ||
    telemetry.airbag_deployed ||
    telemetry.vehicle_rollover ||
    telemetry.speed_drop_kmh >= 35
  for (let i = 0; i < WAVEFORM_POINTS; i++) {
    const jitter = Math.sin(i * 0.7) * 0.28 + Math.cos(i * 1.3) * 0.14
    if (isCrash && i === WAVEFORM_POINTS - 8) {
      samples.push({
        t: i,
        gForce: Number(telemetry.impact_g_force.toFixed(1)),
        speedDrop: Number(telemetry.speed_drop_kmh.toFixed(1)),
      })
    } else {
      samples.push({
        t: i,
        gForce: Number(Math.max(0.4, 1.15 + jitter).toFixed(1)),
        speedDrop: Number(Math.max(0, 2.2 + jitter * 1.8).toFixed(1)),
      })
    }
  }
  return samples
}

export function useGoldenHour() {
  const defaultTelemetry = SCENARIO_PRESETS[0].telemetry
  const initialEval = evaluateLocal(defaultTelemetry)

  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('checking')
  const [serverTime, setServerTime] = useState<string>(() => clockLabel())
  const [connectedClients, setConnectedClients] = useState<number>(1)
  const [timeScale, setTimeScaleState] = useState<number>(10)
  const [missionPhase, setMissionPhase] = useState<MissionPhase>('en_route_scene')
  const [etaToSceneSec, setEtaToSceneSec] = useState<number>(
    initialEval.dispatch.eta.ambulance_to_scene_min * 60,
  )
  const [etaToHospitalSec, setEtaToHospitalSec] = useState<number>(
    initialEval.dispatch.eta.scene_to_hospital_min * 60,
  )
  const [loadingSec, setLoadingSec] = useState<number>(LOADING_DURATION_SEC)

  const [ambulances, setAmbulances] = useState<AmbulanceUnit[]>(INITIAL_AMBULANCES)
  const [hospitals, setHospitals] = useState<HospitalFacility[]>(INITIAL_HOSPITALS)
  const [presets] = useState(SCENARIO_PRESETS)
  const [impact, setImpact] = useState<ImpactMetrics>(BASELINE_IMPACT)
  const [telemetry, setTelemetry] = useState<TelemetryInput>(defaultTelemetry)
  const [evaluation, setEvaluation] = useState<EvaluateResponse>(initialEval)
  const [waveform, setWaveform] = useState<TelemetrySample[]>(() =>
    buildInitialWaveform(defaultTelemetry),
  )
  const [goldenHourSeconds, setGoldenHourSeconds] = useState<number>(
    initialEval.triage.golden_hour_seconds_remaining,
  )
  const [checkedStepIds, setCheckedStepIds] = useState<Set<string>>(() => new Set())
  const [reservation, setReservation] = useState<ReserveBedResponse | null>(null)
  const [reserving, setReserving] = useState(false)
  const [ambulanceProgress, setAmbulanceProgress] = useState(0.08)
  const [loggedMinutesSaved, setLoggedMinutesSaved] = useState<number | null>(null)
  const [events, setEvents] = useState<LiveEvent[]>([
    {
      id: 'init-1',
      time: clockLabel(),
      kind: 'alert',
      text: 'Starting live connection to emergency hub',
    },
  ])

  const wsRef = useRef<WebSocket | null>(null)
  const wsConnectedRef = useRef(false)
  const eventSeqRef = useRef(1)
  const waveSeqRef = useRef(WAVEFORM_POINTS)
  const totalSceneSecRef = useRef(
    Math.max(18, initialEval.dispatch.eta.ambulance_to_scene_min * 60),
  )
  const totalHospSecRef = useRef(
    Math.max(24, initialEval.dispatch.eta.scene_to_hospital_min * 60),
  )
  const pendingSpikeRef = useRef<{ gForce: number; speedDrop: number } | null>(null)
  const localPhaseRef = useRef<MissionPhase>('en_route_scene')
  localPhaseRef.current = missionPhase
  const timeScaleRef = useRef(timeScale)
  timeScaleRef.current = timeScale

  const pushLocalEvent = useCallback(
    (kind: LiveEvent['kind'], text: string) => {
      eventSeqRef.current += 1
      setEvents((prev) =>
        [
          {
            id: `local-${eventSeqRef.current}`,
            time: clockLabel(),
            kind,
            text,
          },
          ...prev,
        ].slice(0, 16),
      )
    },
    [],
  )

  const sendWs = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload))
      return true
    }
    return false
  }, [])

  // WebSocket live connection with automatic reconnect & graceful static fallback
  useEffect(() => {
    let closedByUnmount = false
    let reconnectTimer: number | null = null

    const connect = () => {
      if (closedByUnmount) return
      let ws: WebSocket
      try {
        ws = new WebSocket(resolveWsUrl())
      } catch {
        setConnectionMode('local')
        return
      }
      wsRef.current = ws

      const openTimeout = window.setTimeout(() => {
        if (!wsConnectedRef.current && !closedByUnmount) {
          setConnectionMode('local')
        }
      }, 2200)

      ws.onopen = () => {
        window.clearTimeout(openTimeout)
        wsConnectedRef.current = true
        setConnectionMode('api')
      }

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as LiveTickPayload
          if (data.type !== 'live_tick') return
          setServerTime(data.server_time)
          setConnectedClients(data.connected_clients)
          setTimeScaleState(data.time_scale)
          setMissionPhase(data.mission_phase)
          setAmbulanceProgress(data.ambulance_progress)
          setEtaToSceneSec(data.eta_to_scene_sec)
          setEtaToHospitalSec(data.eta_to_hospital_sec)
          setLoadingSec(data.loading_sec)
          setGoldenHourSeconds(data.golden_hour_seconds)
          setAmbulances(data.ambulances)
          setHospitals(data.hospitals)
          setTelemetry(data.telemetry)
          setEvaluation(data.evaluation)
          setReservation(data.reservation)
          setWaveform(data.waveform)
          setEvents(data.events)
          setReserving(false)
        } catch {
          // Ignore malformed frame
        }
      }

      ws.onerror = () => {
        window.clearTimeout(openTimeout)
        wsConnectedRef.current = false
        if (!closedByUnmount) setConnectionMode('local')
      }

      ws.onclose = () => {
        window.clearTimeout(openTimeout)
        wsConnectedRef.current = false
        wsRef.current = null
        if (!closedByUnmount) {
          setConnectionMode('local')
          reconnectTimer = window.setTimeout(connect, 4500)
        }
      }
    }

    connect()

    return () => {
      closedByUnmount = true
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      if (wsRef.current) wsRef.current.close()
    }
  }, [])

  // Offline / Netlify client-side real-time engine when WebSocket is disconnected
  useEffect(() => {
    if (connectionMode === 'api') return

    const timer = window.setInterval(() => {
      const dt = 0.5
      const simDt = dt * timeScaleRef.current
      setServerTime(clockLabel())

      waveSeqRef.current += 1
      const seq = waveSeqRef.current
      const spike = pendingSpikeRef.current
      let gVal = Math.max(
        0.4,
        1.15 + Math.sin(seq * 0.65) * 0.28 + Math.cos(seq * 1.1) * 0.16,
      )
      let dVal = Math.max(0, 2.0 + Math.sin(seq * 0.5) * 1.2)
      if (spike) {
        gVal = spike.gForce
        dVal = spike.speedDrop
        pendingSpikeRef.current = null
      }
      setWaveform((prev) => [
        ...prev.slice(-(WAVEFORM_POINTS - 1)),
        {
          t: seq,
          gForce: Number(gVal.toFixed(1)),
          speedDrop: Number(dVal.toFixed(1)),
        },
      ])

      if (localPhaseRef.current === 'standby') return
      setGoldenHourSeconds((prev) => Math.max(0, prev - dt))

      if (localPhaseRef.current === 'en_route_scene') {
        setEtaToSceneSec((prev) => {
          const next = Math.max(0, prev - simDt)
          const prog =
            totalSceneSecRef.current > 0
              ? 1 - next / totalSceneSecRef.current
              : 1
          setAmbulanceProgress(Math.min(1, Math.max(0, prog)))
          if (next <= 0) {
            setMissionPhase('loading_patient')
            setLoadingSec(LOADING_DURATION_SEC)
            pushLocalEvent('dispatch', 'Ambulance arrived at the crash scene')
          }
          return next
        })
      } else if (localPhaseRef.current === 'loading_patient') {
        setLoadingSec((prev) => {
          const next = Math.max(0, prev - simDt)
          setAmbulanceProgress(1)
          if (next <= 0) {
            setMissionPhase('en_route_hospital')
            pushLocalEvent('dispatch', 'Patient loaded — driving to hospital bed')
          }
          return next
        })
      } else if (localPhaseRef.current === 'en_route_hospital') {
        setEtaToHospitalSec((prev) => {
          const next = Math.max(0, prev - simDt)
          const prog =
            totalHospSecRef.current > 0
              ? 1 + (1 - next / totalHospSecRef.current)
              : 2
          setAmbulanceProgress(Math.min(2, Math.max(1, prog)))
          if (next <= 0) {
            setMissionPhase('delivered')
            pushLocalEvent('bed', 'Patient safely reached free hospital bed')
          }
          return next
        })
      }
    }, 500)

    return () => window.clearInterval(timer)
  }, [connectionMode, pushLocalEvent])

  const applyLocalMission = useCallback(
    (next: TelemetryInput, resetChecklist: boolean, injectSpike: boolean) => {
      setTelemetry(next)
      if (resetChecklist) setCheckedStepIds(new Set())
      if (injectSpike) {
        pendingSpikeRef.current = {
          gForce: next.impact_g_force,
          speedDrop: next.speed_drop_kmh,
        }
      }
      const ev = evaluateLocal(next)
      setEvaluation(ev)
      setGoldenHourSeconds(ev.triage.golden_hour_seconds_remaining)
      if (!ev.triage.crash_detected) {
        setMissionPhase('standby')
        setAmbulanceProgress(0)
        setEtaToSceneSec(0)
        setEtaToHospitalSec(0)
        setReservation(null)
        pushLocalEvent('info', 'Road looks safe — watching sensors live')
      } else if (resetChecklist || injectSpike) {
        totalSceneSecRef.current = Math.max(
          18,
          ev.dispatch.eta.ambulance_to_scene_min * 60,
        )
        totalHospSecRef.current = Math.max(
          24,
          ev.dispatch.eta.scene_to_hospital_min * 60,
        )
        setEtaToSceneSec(totalSceneSecRef.current)
        setEtaToHospitalSec(totalHospSecRef.current)
        setLoadingSec(LOADING_DURATION_SEC)
        setAmbulanceProgress(0.02)
        setMissionPhase('en_route_scene')
        setReservation(null)
        pushLocalEvent(
          'alert',
          `Crash spotted (${next.impact_g_force.toFixed(1)} G) at ${next.location_label}`,
        )
        pushLocalEvent(
          'dispatch',
          `${ev.dispatch.selected_ambulance.callsign} started driving to crash`,
        )
      }
    },
    [pushLocalEvent],
  )

  const applyPreset = useCallback(
    (presetId: string) => {
      setCheckedStepIds(new Set())
      if (sendWs({ action: 'trigger_preset', preset_id: presetId })) {
        return
      }
      const found =
        presetId === 'normal_highway'
          ? null
          : SCENARIO_PRESETS.find((p) => p.id === presetId)
      if (found) {
        setHospitals(INITIAL_HOSPITALS)
        applyLocalMission(found.telemetry, true, true)
      }
    },
    [sendWs, applyLocalMission],
  )

  const applyTelemetry = useCallback(
    (
      next: TelemetryInput,
      options?: { resetChecklist?: boolean; injectSpike?: boolean },
    ) => {
      if (options?.resetChecklist) setCheckedStepIds(new Set())
      if (
        next.scenario_id &&
        next.scenario_id !== 'custom' &&
        options?.resetChecklist
      ) {
        if (sendWs({ action: 'trigger_preset', preset_id: next.scenario_id })) {
          return
        }
      } else if (sendWs({ action: 'update_telemetry', telemetry: next })) {
        return
      }
      applyLocalMission(
        next,
        Boolean(options?.resetChecklist),
        Boolean(options?.injectSpike),
      )
    },
    [sendWs, applyLocalMission],
  )

  const setTimeScale = useCallback(
    (scale: number) => {
      const normalized = scale <= 1 ? 1 : 10
      setTimeScaleState(normalized)
      if (!sendWs({ action: 'set_time_scale', time_scale: normalized })) {
        pushLocalEvent(
          'info',
          normalized === 1
            ? 'Live clock switched to real-world 1x speed'
            : 'Live clock switched to fast 10x watch speed',
        )
      }
    },
    [sendWs, pushLocalEvent],
  )

  const restartMission = useCallback(() => {
    setCheckedStepIds(new Set())
    if (!sendWs({ action: 'restart_mission' })) {
      setHospitals(INITIAL_HOSPITALS)
      applyLocalMission(telemetry, true, true)
    }
  }, [sendWs, applyLocalMission, telemetry])

  const triggerSensorSpike = useCallback(
    (gForce: number, speedDrop: number) => {
      if (
        sendWs({
          action: 'sensor_spike',
          g_force: gForce,
          speed_drop: speedDrop,
        })
      ) {
        return
      }
      applyLocalMission(
        {
          ...telemetry,
          impact_g_force: gForce,
          speed_drop_kmh: speedDrop,
          scenario_id: 'live_sensor',
          location_label: 'Live Device Sensor',
        },
        true,
        true,
      )
    },
    [sendWs, applyLocalMission, telemetry],
  )

  const toggleStep = useCallback((stepId: string) => {
    setCheckedStepIds((prev) => {
      const next = new Set(prev)
      if (next.has(stepId)) next.delete(stepId)
      else next.add(stepId)
      return next
    })
  }, [])

  const confirmReservation = useCallback(
    async (overrideHospitalId?: string, overrideBeds?: number) => {
      const targetHospital = overrideHospitalId
        ? hospitals.find((h) => h.id === overrideHospitalId) ??
          evaluation.dispatch.selected_hospital
        : evaluation.dispatch.selected_hospital
      const requested = overrideBeds ?? telemetry.occupant_count
      const bedsNeeded = Math.max(
        1,
        Math.min(requested, Math.max(1, targetHospital.available_trauma_beds)),
      )
      setReserving(true)
      if (
        sendWs({
          action: 'reserve_bed',
          hospital_id: targetHospital.id,
          beds_requested: bedsNeeded,
        })
      ) {
        return
      }
      const res = reserveBedLocal(targetHospital.id, bedsNeeded)
      setReservation(res)
      if (res.confirmed) {
        pushLocalEvent(
          'bed',
          `Held free bed at ${res.hospital_name} (${res.confirmation_code})`,
        )
      }
      setReserving(false)
    },
    [
      hospitals,
      evaluation.dispatch.selected_hospital,
      telemetry.occupant_count,
      sendWs,
      pushLocalEvent,
    ],
  )

  const logDemoOutcome = useCallback((minutesSaved: number, liftPct: number) => {
    setLoggedMinutesSaved(minutesSaved)
    setImpact((prev) => {
      const totalRuns = prev.simulated_incidents_analyzed + 1
      const nextAvgSaved = Number(
        (
          (prev.golden_hour_minutes_saved * prev.simulated_incidents_analyzed +
            minutesSaved) /
          totalRuns
        ).toFixed(1),
      )
      const nextLift = Number(
        (
          (prev.survival_probability_lift_pct *
            prev.simulated_incidents_analyzed +
            liftPct) /
          totalRuns
        ).toFixed(1),
      )
      return {
        ...prev,
        golden_hour_minutes_saved: nextAvgSaved,
        survival_probability_lift_pct: nextLift,
        simulated_incidents_analyzed: totalRuns,
      }
    })
  }, [])

  return {
    connectionMode,
    serverTime,
    connectedClients,
    timeScale,
    missionPhase,
    etaToSceneSec,
    etaToHospitalSec,
    loadingSec,
    ambulances,
    hospitals,
    presets,
    impact,
    telemetry,
    evaluation,
    waveform,
    goldenHourSeconds,
    checkedStepIds,
    reservation,
    reserving,
    ambulanceProgress,
    loggedMinutesSaved,
    events,
    applyPreset,
    applyTelemetry,
    toggleStep,
    confirmReservation,
    logDemoOutcome,
    setAmbulanceProgress,
    setTimeScale,
    restartMission,
    triggerSensorSpike,
  }
}
