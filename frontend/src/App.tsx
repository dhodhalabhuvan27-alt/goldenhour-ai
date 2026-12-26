import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  INITIAL_AMBULANCES,
  INITIAL_HOSPITALS,
  NORMAL_BASELINE_TELEMETRY,
} from './data/simulation'
import {
  loadIntegrationSettings,
  saveIntegrationSettings,
  sendTelegramDispatchAlert,
  type IntegrationSettings,
} from './engine/externalAlerts'
import {
  fetchOsrmRoute,
  fetchOverpassHospitals,
  generateFleetAround,
} from './engine/geoServices'
import {
  buildFirstAidLocal,
  evaluateDispatchLocal,
  evaluateTriageLocal,
} from './engine/localEngine'
import {
  createSyncTransport,
  getInitialRoomCode,
  saveRoomCode,
  type SyncAlertMeta,
  type SyncEvent,
  type SyncStatus,
  type SyncTransport,
} from './engine/syncChannel'
import { useSpeechGuide } from './hooks/useSpeechGuide'
import { CommandCenter } from './components/CommandCenter'
import { HospitalPortal } from './components/HospitalPortal'
import { IntegrationsDrawer } from './components/IntegrationsDrawer'
import { QrModal } from './components/QrModal'
import { ReportCrashModal } from './components/ReportCrashModal'
import { SensorView } from './components/SensorView'
import { TopNav, type AppRoute } from './components/TopNav'
import type {
  AmbulanceUnit,
  CameraPreset,
  ConsciousnessStatus,
  DispatchResult,
  EvaluateResponse,
  HospitalFacility,
  LiveEvent,
  MissionPhase,
  ReserveBedResponse,
  TelemetryInput,
  TelemetrySample,
} from './types/goldenhour'

const WAVEFORM_POINTS = 34

function normalizeRoute(pathname: string): AppRoute {
  if (pathname.startsWith('/sensor')) return '/sensor'
  if (pathname.startsWith('/hospital')) return '/hospital'
  return '/'
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour12: false })
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? normalizeRoute(window.location.pathname) : '/',
  )
  const [roomCode, setRoomCode] = useState<string>(() => getInitialRoomCode())
  const [settings, setSettings] = useState<IntegrationSettings>(() =>
    loadIntegrationSettings(getInitialRoomCode()),
  )
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local')
  const [qrOpen, setQrOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  const [ambulances, setAmbulances] = useState<AmbulanceUnit[]>(INITIAL_AMBULANCES)
  const [hospitals, setHospitals] = useState<HospitalFacility[]>(INITIAL_HOSPITALS)
  const [hospitalSource, setHospitalSource] = useState<
    'openstreetmap' | 'fallback' | 'synthetic'
  >('synthetic')
  const [routeSource, setRouteSource] = useState<
    'osrm' | 'haversine' | 'corridor'
  >('corridor')
  const [loadingGeo, setLoadingGeo] = useState(false)
  const [osrmOverrides, setOsrmOverrides] = useState<{
    dispatchRoute?: DispatchResult['dispatch_route']
    hospitalRoute?: DispatchResult['hospital_route']
    ambMin?: number
    hospMin?: number
  }>({})

  // Real-case standby on load — no fake pre-loaded crash
  const [telemetry, setTelemetry] = useState<TelemetryInput>(
    NORMAL_BASELINE_TELEMETRY,
  )
  const [missionPhase, setMissionPhase] = useState<MissionPhase>('standby')
  const [ambulanceProgress, setAmbulanceProgress] = useState(0)
  const [etaToSceneSec, setEtaToSceneSec] = useState(0)
  const [etaToHospitalSec, setEtaToHospitalSec] = useState(0)
  const [loadingSec, setLoadingSec] = useState(0)
  const [goldenHourSeconds, setGoldenHourSeconds] = useState(3600)

  const [reservation, setReservation] = useState<ReserveBedResponse | null>(null)
  const [reserving, setReserving] = useState(false)
  const [lastAlert, setLastAlert] = useState<SyncAlertMeta | null>(null)
  const [rerouteNotice, setRerouteNotice] = useState<string | null>(null)
  const [checkedStepIds, setCheckedStepIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview')

  const [waveform, setWaveform] = useState<TelemetrySample[]>(() =>
    Array.from({ length: WAVEFORM_POINTS }, (_, i) => ({
      t: i,
      gForce: Number((1.0 + Math.sin(i * 0.5) * 0.08).toFixed(2)),
      speedDrop: 0,
    })),
  )
  const [events, setEvents] = useState<LiveEvent[]>([
    {
      id: 'init-1',
      time: nowTime(),
      kind: 'info',
      text: 'System standing by — monitoring for crash alerts and live ER bed updates',
    },
  ])

  const eventSeqRef = useRef(1)
  const waveSeqRef = useRef(WAVEFORM_POINTS)
  const pendingSpikeRef = useRef<{ gForce: number; speedDrop: number } | null>(
    null,
  )
  const transportRef = useRef<SyncTransport | null>(null)
  const speech = useSpeechGuide()

  const addEvent = useCallback((kind: LiveEvent['kind'], text: string) => {
    eventSeqRef.current += 1
    setEvents((prev) =>
      [{ id: `ev-${eventSeqRef.current}`, time: nowTime(), kind, text }, ...prev].slice(0, 18),
    )
  }, [])

  const evaluation = useMemo<EvaluateResponse>(() => {
    const triage = evaluateTriageLocal(telemetry)
    const dispatch = evaluateDispatchLocal(telemetry, triage, ambulances, hospitals)
    const first_aid = buildFirstAidLocal(telemetry, triage)

    if (osrmOverrides.dispatchRoute && osrmOverrides.ambMin) {
      dispatch.dispatch_route = osrmOverrides.dispatchRoute
      dispatch.eta.ambulance_to_scene_min = osrmOverrides.ambMin
    }
    if (osrmOverrides.hospitalRoute && osrmOverrides.hospMin) {
      dispatch.hospital_route = osrmOverrides.hospitalRoute
      dispatch.eta.scene_to_hospital_min = osrmOverrides.hospMin
    }
    dispatch.eta.total_golden_hour_arrival_min = Number(
      (
        dispatch.eta.ambulance_to_scene_min +
        dispatch.eta.scene_to_hospital_min
      ).toFixed(1),
    )

    return {
      evaluated_at: new Date().toISOString(),
      telemetry,
      triage,
      dispatch,
      first_aid,
    }
  }, [telemetry, ambulances, hospitals, osrmOverrides])

  const latestRef = useRef({
    telemetry,
    hospitals,
    hospitalSource,
    evaluation,
    reservation,
    lastAlert,
    settings,
    ambulances,
  })
  latestRef.current = {
    telemetry,
    hospitals,
    hospitalSource,
    evaluation,
    reservation,
    lastAlert,
    settings,
    ambulances,
  }

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute)
    if (typeof window !== 'undefined' && window.location.pathname !== nextRoute) {
      window.history.pushState({}, '', nextRoute)
    }
  }, [])

  useEffect(() => {
    const onPop = () => setRoute(normalizeRoute(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const refreshOsrm = useCallback(
    async (
      tel: TelemetryInput,
      ambs: AmbulanceUnit[],
      hosps: HospitalFacility[],
    ) => {
      // Clear previous road geometry right away so stale routes never show during reroute
      setOsrmOverrides({})
      const triage = evaluateTriageLocal(tel)
      const disp = evaluateDispatchLocal(tel, triage, ambs, hosps)
      const [leg1, leg2] = await Promise.all([
        fetchOsrmRoute(
          { lat: disp.selected_ambulance.lat, lng: disp.selected_ambulance.lng },
          { lat: tel.crash_lat, lng: tel.crash_lng },
        ),
        fetchOsrmRoute(
          { lat: tel.crash_lat, lng: tel.crash_lng },
          { lat: disp.selected_hospital.lat, lng: disp.selected_hospital.lng },
        ),
      ])
      setOsrmOverrides({
        dispatchRoute: leg1.route,
        hospitalRoute: leg2.route,
        ambMin: leg1.durationMin,
        hospMin: leg2.durationMin,
      })
      setRouteSource(
        leg1.source === 'osrm' || leg2.source === 'osrm' ? 'osrm' : 'haversine',
      )
      setEtaToSceneSec(Math.max(18, leg1.durationMin * 60))
      setEtaToHospitalSec(Math.max(24, leg2.durationMin * 60))
      if (leg1.source === 'osrm') {
        addEvent(
          'info',
          `Real road route loaded from OSRM (${(leg1.durationMin + leg2.durationMin).toFixed(1)} min total)`,
        )
      }
    },
    [addEvent],
  )

  const fireTelegram = useCallback(
    async (
      contextTag: string,
      tel?: TelemetryInput,
      hosps?: HospitalFacility[],
      ambs?: AmbulanceUnit[],
    ) => {
      const cur = latestRef.current
      const t = tel ?? cur.telemetry
      const h = hosps ?? cur.hospitals
      const a = ambs ?? cur.ambulances
      const triage = evaluateTriageLocal(t)
      const disp = evaluateDispatchLocal(t, triage, a, h)
      const meta = await sendTelegramDispatchAlert(
        t,
        triage,
        disp,
        h,
        contextTag,
      )
      setLastAlert(meta)
      addEvent(
        meta.sent ? 'alert' : 'info',
        meta.sent
          ? `Telegram alert sent (${contextTag})`
          : `Alert preview ready (${contextTag})`,
      )
      if (transportRef.current) {
        transportRef.current.send({
          kind: 'alert_sent',
          alert: meta,
          senderId: transportRef.current.senderId,
        })
      }
    },
    [addEvent],
  )

  const applyHospitalBedChange = useCallback(
    (hospitalId: string, nextBeds: number, broadcast: boolean) => {
      const cur = latestRef.current
      const prevTarget = cur.evaluation.dispatch.selected_hospital
      const nextHospitals = cur.hospitals.map((h) =>
        h.id === hospitalId
          ? {
              ...h,
              available_trauma_beds: Math.max(
                0,
                Math.min(h.total_trauma_beds, nextBeds),
              ),
              current_load_pct: Math.round(
                ((h.total_trauma_beds -
                  Math.max(0, Math.min(h.total_trauma_beds, nextBeds))) /
                  h.total_trauma_beds) *
                  100,
              ),
            }
          : h,
      )

      if (nextHospitals.every((h) => h.available_trauma_beds === 0)) {
        addEvent('bed', 'Kept 1 surge bed open so an ambulance can still route')
        return
      }

      setHospitals(nextHospitals)
      const newTriage = evaluateTriageLocal(cur.telemetry)
      const newDisp = evaluateDispatchLocal(
        cur.telemetry,
        newTriage,
        cur.ambulances,
        nextHospitals,
      )

      const updatedHosp = nextHospitals.find((h) => h.id === hospitalId)
      if (
        cur.evaluation.triage.crash_detected &&
        newDisp.selected_hospital.id !== prevTarget.id
      ) {
        const notice = `${prevTarget.name} hit 0 beds — rerouted to ${newDisp.selected_hospital.name}`
        setRerouteNotice(notice)
        setReservation(null)
        addEvent('alert', notice)
        refreshOsrm(cur.telemetry, cur.ambulances, nextHospitals)
        if (broadcast) {
          fireTelegram(
            'Hospital Reroute',
            cur.telemetry,
            nextHospitals,
            cur.ambulances,
          )
        }
        window.setTimeout(() => setRerouteNotice(null), 9000)
      } else if (updatedHosp) {
        addEvent(
          'bed',
          `${updatedHosp.name} updated: ${updatedHosp.available_trauma_beds} free trauma beds`,
        )
      }

      if (broadcast && transportRef.current) {
        transportRef.current.send({
          kind: 'hospital_beds_updated',
          hospitalId,
          availableBeds: nextBeds,
          senderId: transportRef.current.senderId,
        })
      }
    },
    [addEvent, refreshOsrm, fireTelegram],
  )

  const handleLoadRealArea = useCallback(async () => {
    setLoadingGeo(true)
    const getCoords = (): Promise<{ lat: number; lng: number; label: string }> =>
      new Promise((resolve) => {
        if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) =>
              resolve({
                lat: Number(pos.coords.latitude.toFixed(6)),
                lng: Number(pos.coords.longitude.toFixed(6)),
                label: 'Current GPS Area',
              }),
            () =>
              resolve({
                lat: latestRef.current.telemetry.crash_lat,
                lng: latestRef.current.telemetry.crash_lng,
                label: latestRef.current.telemetry.location_label,
              }),
            { timeout: 6000 },
          )
        } else {
          resolve({
            lat: latestRef.current.telemetry.crash_lat,
            lng: latestRef.current.telemetry.crash_lng,
            label: latestRef.current.telemetry.location_label,
          })
        }
      })

    const target = await getCoords()
    const { hospitals: realHosps, source } = await fetchOverpassHospitals(
      target.lat,
      target.lng,
      12000,
    )
    const fleet = generateFleetAround(target.lat, target.lng)
    const nextTel: TelemetryInput = {
      ...latestRef.current.telemetry,
      crash_lat: target.lat,
      crash_lng: target.lng,
      location_label: target.label,
    }
    setHospitals(realHosps)
    setHospitalSource(source)
    setAmbulances(fleet)
    setTelemetry(nextTel)
    setReservation(null)
    addEvent(
      'info',
      source === 'openstreetmap'
        ? `Loaded ${realHosps.length} real nearby hospitals from OpenStreetMap`
        : 'Overpass timed out — loaded fallback hospitals for your coordinates',
    )
    if (latestRef.current.evaluation.triage.crash_detected) {
      await refreshOsrm(nextTel, fleet, realHosps)
    }
    if (transportRef.current) {
      transportRef.current.send({
        kind: 'hospitals_loaded',
        hospitals: realHosps,
        source,
        senderId: transportRef.current.senderId,
      })
    }
    setLoadingGeo(false)
  }, [addEvent, refreshOsrm])

  // Real-time multi-device sync (Supabase Realtime or BroadcastChannel + localStorage)
  useEffect(() => {
    const transport = createSyncTransport(
      roomCode,
      (evt: SyncEvent) => {
        if (evt.kind === 'crash_triggered') {
          setTelemetry(evt.telemetry)
          setCheckedStepIds(new Set())
          setReservation(null)
          setMissionPhase('en_route_scene')
          setAmbulanceProgress(0.02)
          setGoldenHourSeconds(3600)
          pendingSpikeRef.current = {
            gForce: evt.telemetry.impact_g_force,
            speedDrop: evt.telemetry.speed_drop_kmh,
          }
          addEvent(
            'alert',
            `Active crash received (${evt.telemetry.impact_g_force.toFixed(1)} G) at ${evt.telemetry.location_label}`,
          )
          refreshOsrm(
            evt.telemetry,
            latestRef.current.ambulances,
            latestRef.current.hospitals,
          )
        } else if (evt.kind === 'clear_crash') {
          setTelemetry(NORMAL_BASELINE_TELEMETRY)
          setOsrmOverrides({})
          setMissionPhase('standby')
          setAmbulanceProgress(0)
          setReservation(null)
          setRerouteNotice(null)
          addEvent('info', 'Incident resolved — back on live standby')
        } else if (evt.kind === 'hospital_beds_updated') {
          applyHospitalBedChange(evt.hospitalId, evt.availableBeds, false)
        } else if (evt.kind === 'hospitals_loaded') {
          setHospitals(evt.hospitals)
          setHospitalSource(evt.source)
        } else if (evt.kind === 'bed_reserved') {
          setReservation({
            confirmed: true,
            confirmation_code: evt.code,
            hospital_id: evt.hospitalId,
            hospital_name:
              latestRef.current.hospitals.find((h) => h.id === evt.hospitalId)
                ?.name ?? 'Hospital',
            beds_reserved: evt.bedsReserved,
            remaining_available_beds: Math.max(
              0,
              (latestRef.current.hospitals.find((h) => h.id === evt.hospitalId)
                ?.available_trauma_beds ?? 1) - evt.bedsReserved,
            ),
            reserved_at: new Date().toISOString(),
            message: 'Bed held',
          })
        } else if (evt.kind === 'alert_sent') {
          setLastAlert(evt.alert)
        } else if (evt.kind === 'request_state') {
          const cur = latestRef.current
          transport.send({
            kind: 'state_snapshot',
            senderId: transport.senderId,
            snapshot: {
              telemetry: cur.telemetry,
              hospitals: cur.hospitals,
              hospitalSource: cur.hospitalSource,
              reservedHospitalId: cur.reservation?.hospital_id ?? null,
              reservationCode: cur.reservation?.confirmation_code ?? null,
              lastAlert: cur.lastAlert,
              crashActive: cur.evaluation.triage.crash_detected,
              crashTimestamp: Date.now(),
              updatedAt: Date.now(),
            },
          })
        } else if (evt.kind === 'state_snapshot') {
          setTelemetry(evt.snapshot.telemetry)
          setHospitals(evt.snapshot.hospitals)
          setHospitalSource(evt.snapshot.hospitalSource)
          if (evt.snapshot.lastAlert) setLastAlert(evt.snapshot.lastAlert)
          if (evt.snapshot.crashActive) setMissionPhase('en_route_scene')
        }
      },
      setSyncStatus,
    )
    transportRef.current = transport
    return () => {
      transport.destroy()
      transportRef.current = null
    }
  }, [roomCode, addEvent, applyHospitalBedChange, refreshOsrm])

  // True 1x real-time wall-clock ticker (no fake fast-forward)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const dt = 1.0
      waveSeqRef.current += 1
      const seq = waveSeqRef.current
      const spike = pendingSpikeRef.current
      let g = Number((1.0 + Math.sin(seq * 0.55) * 0.08).toFixed(2))
      let d = 0
      if (spike) {
        g = spike.gForce
        d = spike.speedDrop
        pendingSpikeRef.current = null
      }
      setWaveform((prev) => [
        ...prev.slice(-(WAVEFORM_POINTS - 1)),
        { t: seq, gForce: g, speedDrop: d },
      ])

      if (missionPhase === 'standby') return
      setGoldenHourSeconds((prev) => Math.max(0, prev - dt))

      if (missionPhase === 'en_route_scene') {
        const total = Math.max(
          18,
          evaluation.dispatch.eta.ambulance_to_scene_min * 60,
        )
        setEtaToSceneSec((prev) => {
          const next = Math.max(0, prev - dt)
          setAmbulanceProgress(Math.min(1, Math.max(0, 1 - next / total)))
          if (next <= 0) {
            setMissionPhase('loading_patient')
            setLoadingSec(180)
            addEvent(
              'dispatch',
              `${evaluation.dispatch.selected_ambulance.callsign} arrived on scene`,
            )
          }
          return next
        })
      } else if (missionPhase === 'loading_patient') {
        setLoadingSec((prev) => {
          const next = Math.max(0, prev - dt)
          setAmbulanceProgress(1)
          if (next <= 0) {
            setMissionPhase('en_route_hospital')
            addEvent(
              'dispatch',
              `Patient departing for ${evaluation.dispatch.selected_hospital.name}`,
            )
          }
          return next
        })
      } else if (missionPhase === 'en_route_hospital') {
        const total = Math.max(
          24,
          evaluation.dispatch.eta.scene_to_hospital_min * 60,
        )
        setEtaToHospitalSec((prev) => {
          const next = Math.max(0, prev - dt)
          setAmbulanceProgress(
            Math.min(2, Math.max(1, 1 + (1 - next / total))),
          )
          if (next <= 0) {
            setMissionPhase('delivered')
            addEvent(
              'bed',
              `Patient arrived at ${evaluation.dispatch.selected_hospital.name}`,
            )
          }
          return next
        })
      }
    }, 1000)
    return () => window.clearInterval(timer)
  }, [
    missionPhase,
    evaluation.dispatch.eta.ambulance_to_scene_min,
    evaluation.dispatch.eta.scene_to_hospital_min,
    evaluation.dispatch.selected_ambulance.callsign,
    evaluation.dispatch.selected_hospital.name,
    addEvent,
  ])

  const activateCrash = useCallback(
    (nextTel: TelemetryInput, label: string) => {
      setTelemetry(nextTel)
      setCheckedStepIds(new Set())
      setMissionPhase('en_route_scene')
      setAmbulanceProgress(0.02)
      setGoldenHourSeconds(3600)
      setReservation(null)
      setRerouteNotice(null)
      pendingSpikeRef.current = {
        gForce: nextTel.impact_g_force,
        speedDrop: nextTel.speed_drop_kmh,
      }
      addEvent('alert', `${label} (${nextTel.impact_g_force.toFixed(1)} G) at ${nextTel.location_label}`)
      refreshOsrm(nextTel, ambulances, hospitals)
      fireTelegram(label, nextTel, hospitals, ambulances)
      if (transportRef.current) {
        transportRef.current.send({
          kind: 'crash_triggered',
          telemetry: nextTel,
          crashTimestamp: Date.now(),
          senderId: transportRef.current.senderId,
        })
      }
    },
    [addEvent, refreshOsrm, fireTelegram, ambulances, hospitals],
  )

  const handleSaveSettings = useCallback((next: IntegrationSettings) => {
    saveIntegrationSettings(next)
    const cleanedRoom = saveRoomCode(next.roomCode)
    setSettings({ ...next, roomCode: cleanedRoom })
    setRoomCode(cleanedRoom)
  }, [])

  const handleTriggerSos = useCallback(
    ({
      peakG,
      lat,
      lng,
      rollover,
    }: {
      peakG: number
      lat: number
      lng: number
      rollover: boolean
    }) => {
      activateCrash(
        {
          impact_g_force: Number(peakG.toFixed(1)),
          speed_drop_kmh: Math.min(140, Math.round(peakG * 2.8)),
          airbag_deployed: peakG >= 18,
          vehicle_rollover: rollover,
          occupant_count: 2,
          consciousness_status: peakG >= 24 ? 'unresponsive' : 'unknown',
          crash_lat: lat,
          crash_lng: lng,
          scenario_id: 'live_phone_sos',
          location_label: 'Live GPS Crash Site',
        },
        'Phone SOS Confirmed',
      )
    },
    [activateCrash],
  )

  const handleReportSubmit = useCallback(
    (payload: {
      locationLabel: string
      lat: number
      lng: number
      occupantCount: number
      consciousness: ConsciousnessStatus
      rollover: boolean
      airbagDeployed: boolean
      impactG: number
      speedDrop: number
    }) => {
      activateCrash(
        {
          impact_g_force: payload.impactG,
          speed_drop_kmh: payload.speedDrop,
          airbag_deployed: payload.airbagDeployed,
          vehicle_rollover: payload.rollover,
          occupant_count: payload.occupantCount,
          consciousness_status: payload.consciousness,
          crash_lat: payload.lat,
          crash_lng: payload.lng,
          scenario_id: 'reported_incident',
          location_label: payload.locationLabel,
        },
        'Emergency Report Dispatched',
      )
      navigate('/')
    },
    [activateCrash, navigate],
  )

  const handleResolveIncident = useCallback(() => {
    setTelemetry(NORMAL_BASELINE_TELEMETRY)
    setOsrmOverrides({})
    setMissionPhase('standby')
    setAmbulanceProgress(0)
    setReservation(null)
    setRerouteNotice(null)
    setLastAlert(null)
    addEvent('info', 'Incident resolved — system returned to standby')
    if (transportRef.current) {
      transportRef.current.send({
        kind: 'clear_crash',
        senderId: transportRef.current.senderId,
      })
    }
  }, [addEvent])

  const handleConfirmReservation = useCallback(() => {
    const h = evaluation.dispatch.selected_hospital
    if (reservation?.confirmed && reservation.hospital_id === h.id) return
    const bedsNeeded = Math.max(
      1,
      Math.min(telemetry.occupant_count, h.available_trauma_beds),
    )
    const remaining = Math.max(0, h.available_trauma_beds - bedsNeeded)
    setReserving(true)
    const code = `GH-${Math.floor(1000 + Math.random() * 9000)}`
    setReservation({
      confirmed: true,
      confirmation_code: code,
      hospital_id: h.id,
      hospital_name: h.name,
      beds_reserved: bedsNeeded,
      remaining_available_beds: remaining,
      reserved_at: new Date().toISOString(),
      message: `Held ${bedsNeeded} bed(s)`,
    })
    addEvent('bed', `Held free bed at ${h.name} (${code})`)
    if (transportRef.current) {
      transportRef.current.send({
        kind: 'bed_reserved',
        hospitalId: h.id,
        code,
        bedsReserved: bedsNeeded,
        senderId: transportRef.current.senderId,
      })
    }
    setReserving(false)
  }, [
    evaluation.dispatch.selected_hospital,
    reservation,
    telemetry.occupant_count,
    addEvent,
  ])

  const handleResetBeds = useCallback(() => {
    setHospitals(INITIAL_HOSPITALS)
    setHospitalSource('synthetic')
    setReservation(null)
    setRerouteNotice(null)
    addEvent('info', 'All hospital beds reset')
    if (transportRef.current) {
      transportRef.current.send({
        kind: 'hospitals_loaded',
        hospitals: INITIAL_HOSPITALS,
        source: 'synthetic',
        senderId: transportRef.current.senderId,
      })
    }
  }, [addEvent])

  return (
    <div className="min-h-screen bg-[#f4f1ec] text-[#282828]">
      <TopNav
        route={route}
        onNavigate={navigate}
        syncStatus={syncStatus}
        roomCode={roomCode}
        crashActive={evaluation.triage.crash_detected}
        onOpenQr={() => setQrOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenReport={() => setReportOpen(true)}
      />

      <main>
        {route === '/' && (
          <CommandCenter
            ambulances={ambulances}
            hospitals={hospitals}
            hospitalSource={hospitalSource}
            routeSource={routeSource}
            loadingGeo={loadingGeo}
            evaluation={evaluation}
            waveform={waveform}
            goldenHourSeconds={goldenHourSeconds}
            ambulanceProgress={ambulanceProgress}
            missionPhase={missionPhase}
            etaToSceneSec={etaToSceneSec}
            etaToHospitalSec={etaToHospitalSec}
            loadingSec={loadingSec}
            events={events}
            lastAlert={lastAlert}
            rerouteNotice={rerouteNotice}
            reservation={reservation}
            reserving={reserving}
            cameraPreset={cameraPreset}
            onChangeCameraPreset={setCameraPreset}
            onLoadRealArea={handleLoadRealArea}
            onOpenReport={() => setReportOpen(true)}
            onResolveIncident={handleResolveIncident}
            onSendTelegram={() => fireTelegram('Manual Dispatch Alert')}
            onConfirmReservation={handleConfirmReservation}
            onOpenFirstAid={() => navigate('/sensor')}
            onOpenHospitalPortal={() => navigate('/hospital')}
          />
        )}

        {route === '/sensor' && (
          <SensorView
            evaluation={evaluation}
            checkedStepIds={checkedStepIds}
            onToggleStep={(stepId) => {
              setCheckedStepIds((prev) => {
                const next = new Set(prev)
                if (next.has(stepId)) next.delete(stepId)
                else next.add(stepId)
                return next
              })
            }}
            speechSupported={speech.supported}
            muted={speech.muted}
            speakingId={speech.speakingId}
            onToggleMute={speech.toggleMute}
            onSpeak={speech.speak}
            onStopSpeech={speech.stop}
            onTriggerSos={handleTriggerSos}
            onResetCrash={handleResolveIncident}
            crashAlreadyActive={evaluation.triage.crash_detected}
          />
        )}

        {route === '/hospital' && (
          <HospitalPortal
            hospitals={hospitals}
            hospitalSource={hospitalSource}
            evaluation={evaluation}
            crashActive={evaluation.triage.crash_detected}
            onAdjustBeds={(id, beds) => applyHospitalBedChange(id, beds, true)}
            onResetBeds={handleResetBeds}
            onOpenCommand={() => navigate('/')}
          />
        )}
      </main>

      <QrModal
        open={qrOpen}
        roomCode={roomCode}
        onClose={() => setQrOpen(false)}
        onNavigate={(p) => navigate(normalizeRoute(p))}
      />

      <IntegrationsDrawer
        open={settingsOpen}
        settings={settings}
        syncStatus={syncStatus}
        onSave={handleSaveSettings}
        onClose={() => setSettingsOpen(false)}
      />

      <ReportCrashModal
        open={reportOpen}
        defaultLat={telemetry.crash_lat}
        defaultLng={telemetry.crash_lng}
        onClose={() => setReportOpen(false)}
        onSubmit={handleReportSubmit}
      />
    </div>
  )
}
