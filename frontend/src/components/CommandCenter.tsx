import { useState } from 'react'
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  MapPin,
  QrCode,
  Send,
  X,
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import {
  buildMapLinks,
  type MapRouteMode,
} from '../utils/mapLinks'
import type { SyncAlertMeta } from '../engine/syncChannel'
import type {
  AmbulanceUnit,
  CameraPreset,
  EvaluateResponse,
  HospitalFacility,
  LiveEvent,
  MissionPhase,
  ReserveBedResponse,
  TelemetrySample,
} from '../types/goldenhour'
import {
  plainCareTier,
  plainInjury,
  plainTriageLabel,
} from '../utils/plainLanguage'
import { DispatchMap } from './DispatchMap'
import { Scene3D } from './Scene3D'
import { TelemetryChart } from './TelemetryChart'

interface CommandCenterProps {
  ambulances: AmbulanceUnit[]
  hospitals: HospitalFacility[]
  hospitalSource: 'openstreetmap' | 'fallback' | 'synthetic'
  routeSource: 'osrm' | 'haversine' | 'corridor'
  loadingGeo: boolean
  evaluation: EvaluateResponse
  waveform: TelemetrySample[]
  goldenHourSeconds: number
  ambulanceProgress: number
  missionPhase: MissionPhase
  etaToSceneSec: number
  etaToHospitalSec: number
  loadingSec: number
  events: LiveEvent[]
  lastAlert: SyncAlertMeta | null
  rerouteNotice: string | null
  reservation: ReserveBedResponse | null
  reserving: boolean
  cameraPreset: CameraPreset
  onChangeCameraPreset: (preset: CameraPreset) => void
  onLoadRealArea: () => void
  onOpenReport: () => void
  onResolveIncident: () => void
  onSendTelegram: () => void
  onConfirmReservation: () => void
  onOpenFirstAid: () => void
  onOpenHospitalPortal: () => void
}

type StageMode = 'leaflet' | '3d' | 'schematic'

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function formatShortEta(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  if (m === 0) return `${s}s`
  return `${m}m ${String(s).padStart(2, '0')}s`
}

const TRIAGE_COLORS = {
  Low: '#024442',
  Moderate: '#da6e00',
  Severe: '#c8521c',
  Critical: '#bf3922',
} as const

const EVENT_COLORS: Record<LiveEvent['kind'], string> = {
  alert: '#bf3922',
  dispatch: '#304f6e',
  bed: '#024442',
  info: '#7f7a72',
}

export function CommandCenter({
  ambulances,
  hospitals,
  hospitalSource,
  routeSource,
  loadingGeo,
  evaluation,
  waveform,
  goldenHourSeconds,
  ambulanceProgress,
  missionPhase,
  etaToSceneSec,
  etaToHospitalSec,
  loadingSec,
  events,
  lastAlert,
  rerouteNotice,
  reservation,
  reserving,
  cameraPreset,
  onChangeCameraPreset,
  onLoadRealArea,
  onOpenReport,
  onResolveIncident,
  onSendTelegram,
  onConfirmReservation,
  onOpenFirstAid,
  onOpenHospitalPortal,
}: CommandCenterProps) {
  const [stageMode, setStageMode] = useState<StageMode>('leaflet')
  const [navMode, setNavMode] = useState<MapRouteMode>('full')
  const [navQrOpen, setNavQrOpen] = useState(false)
  const { telemetry, triage, dispatch } = evaluation
  const triageColor = TRIAGE_COLORS[triage.triage_level]
  const bypassed = dispatch.bypassed_hospitals[0]
  const mapLinks = buildMapLinks(
    telemetry.crash_lat,
    telemetry.crash_lng,
    dispatch.selected_hospital.lat,
    dispatch.selected_hospital.lng,
    navMode,
  )
  const activeDestLat =
    navMode === 'crash' ? telemetry.crash_lat : dispatch.selected_hospital.lat
  const activeDestLng =
    navMode === 'crash' ? telemetry.crash_lng : dispatch.selected_hospital.lng
  const orderedNavButtons =
    mapLinks.preferred === 'apple'
      ? [
          { id: 'apple' as const, label: 'Open in Apple Maps', short: 'Apple Maps', url: mapLinks.appleUrl, primary: true },
          { id: 'google' as const, label: 'Open in Google Maps', short: 'Google Maps', url: mapLinks.googleUrl, primary: false },
        ]
      : [
          { id: 'google' as const, label: 'Open in Google Maps', short: 'Google Maps', url: mapLinks.googleUrl, primary: true },
          { id: 'apple' as const, label: 'Open in Apple Maps', short: 'Apple Maps', url: mapLinks.appleUrl, primary: false },
        ]

  const liveHeadline =
    missionPhase === 'standby'
      ? 'Monitoring road network — no active emergency'
      : missionPhase === 'en_route_scene'
        ? `Ambulance en route to crash — ${formatShortEta(etaToSceneSec)} ETA`
        : missionPhase === 'loading_patient'
          ? `Crew on scene stabilizing patient (${formatShortEta(loadingSec)})`
          : missionPhase === 'en_route_hospital'
            ? `En route to ${dispatch.selected_hospital.name} — ${formatShortEta(etaToHospitalSec)} ETA`
            : `Patient arrived at ${dispatch.selected_hospital.name}`

  return (
    <div>
      {rerouteNotice && (
        <div
          className="border-l-[6px] border-[#bf3922] bg-[#3e2022] px-5 py-3 text-[13.5px] font-medium text-[#f4f1ec]"
          role="alert"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 lg:px-5">
            <span>LIVE REROUTE TRIGGERED — ER AT CAPACITY: {rerouteNotice}</span>
            <span className="tabular font-mono text-[12px] text-[#e3d9c7]">
              Route recalculated
            </span>
          </div>
        </div>
      )}

      {/* Hero map & 3D stage */}
      <section className="w-full bg-[#ebe6dc]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 pb-3 pt-5 lg:px-10">
          <div>
            <h1 className="text-[26px] font-semibold leading-tight text-[#282828] sm:text-[32px]">
              {liveHeadline}
            </h1>
            <p className="mt-1 max-w-2xl text-[14px] text-[#5c5852]">
              {triage.crash_detected
                ? `${dispatch.selected_ambulance.callsign} matched with ${dispatch.selected_hospital.name} · Hospitals: ${hospitalSource === 'openstreetmap' ? 'OpenStreetMap live' : 'fallback corridor'} · Routing: ${routeSource === 'osrm' ? 'OSRM real roads' : 'corridor fallback'}`
                : 'Live dispatch map ready for phone crash alerts, real nearby hospitals, and street-level road routing'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingGeo}
              onClick={onLoadRealArea}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#024442] px-3 py-2 text-[12px] font-medium text-[#f4f1ec] hover:bg-[#035956] disabled:opacity-60"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>
                {loadingGeo ? 'Locating hospitals' : 'Use My Location'}
              </span>
            </button>

            {triage.crash_detected ? (
              <button
                type="button"
                onClick={onResolveIncident}
                className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#e3d9c7] px-3 py-2 text-[12px] font-medium text-[#282828] hover:bg-[#d8ccb6]"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Resolve Incident</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenReport}
                className="inline-flex items-center rounded-[2px] bg-[#bf3922] px-3 py-2 text-[12px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
              >
                Report Real Crash
              </button>
            )}

            <div
              className="inline-flex rounded-[2px] bg-[#e3d9c7] p-1 text-[12px]"
              role="group"
              aria-label="Map view style"
            >
              {(
                [
                  { id: 'leaflet', label: 'Real Map' },
                  { id: '3d', label: '3D City' },
                  { id: 'schematic', label: 'Simple Map' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStageMode(opt.id)}
                  className={`rounded-[2px] px-2.5 py-1 font-medium ${
                    stageMode === opt.id
                      ? 'bg-[#282828] text-[#f4f1ec]'
                      : 'text-[#5c5852] hover:text-[#282828]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="w-full">
          {stageMode === '3d' ? (
            <Scene3D
              ambulances={ambulances}
              hospitals={hospitals}
              crashLocation={{
                lat: telemetry.crash_lat,
                lng: telemetry.crash_lng,
              }}
              locationLabel={telemetry.location_label}
              dispatch={dispatch}
              crashDetected={triage.crash_detected}
              vehicleRollover={telemetry.vehicle_rollover}
              occupantCount={telemetry.occupant_count}
              ambulanceProgress={ambulanceProgress}
              cameraPreset={cameraPreset}
              onChangeCameraPreset={onChangeCameraPreset}
              onWebGLUnavailable={() => setStageMode('leaflet')}
            />
          ) : (
            <DispatchMap
              ambulances={ambulances}
              hospitals={hospitals}
              crashLocation={{
                lat: telemetry.crash_lat,
                lng: telemetry.crash_lng,
              }}
              locationLabel={telemetry.location_label}
              dispatch={dispatch}
              crashDetected={triage.crash_detected}
              ambulanceProgress={ambulanceProgress}
              mode={stageMode}
            />
          )}
        </div>
      </section>

      {/* Instant summary bar */}
      <section className="bg-[#ffffff]">
        <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-6 px-5 py-5 md:grid-cols-3 lg:px-10">
          <div className="flex items-start gap-3">
            <span
              className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-[1px]"
              style={{
                backgroundColor: triage.crash_detected ? '#bf3922' : '#024442',
              }}
            />
            <div>
              <div className="text-[14.5px] font-semibold text-[#282828]">
                {triage.crash_detected
                  ? `${dispatch.selected_ambulance.callsign} dispatched (${dispatch.selected_ambulance.tier})`
                  : 'Ambulances ready'}
              </div>
              <p className="mt-0.5 text-[12.5px] text-[#5c5852]">
                {plainCareTier(dispatch.selected_ambulance.tier)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <span className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-[1px] bg-[#024442]" />
            <div>
              <div className="text-[14.5px] font-semibold text-[#282828]">
                {dispatch.selected_hospital.name} ({dispatch.selected_hospital.available_trauma_beds} free)
              </div>
              <p className="mt-0.5 text-[12.5px] text-[#5c5852]">
                {bypassed
                  ? `Skipped full ${bypassed.facility.name} (0 beds)`
                  : 'All open hospitals checked live'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            {orderedNavButtons.map((btn) => (
              <a
                key={btn.id}
                href={btn.url}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1.5 rounded-[2px] px-3 py-2 text-[12.5px] font-medium ${
                  btn.primary
                    ? 'bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632]'
                    : 'bg-[#f4f1ec] text-[#282828] hover:bg-[#e3d9c7]'
                }`}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{btn.short}</span>
              </a>
            ))}

            <button
              type="button"
              onClick={onSendTelegram}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#304f6e] px-3 py-2 text-[12.5px] font-medium text-[#f4f1ec] hover:bg-[#253f59]"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Telegram Alert</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main editorial readout */}
      <div className="mx-auto grid max-w-[1440px] grid-cols-1 gap-8 px-5 py-10 lg:grid-cols-12 lg:px-10">
        <div className="flex flex-col gap-8 lg:col-span-8">
          <TelemetryChart
            samples={waveform}
            currentGForce={telemetry.impact_g_force}
            currentSpeedDrop={telemetry.speed_drop_kmh}
            crashDetected={triage.crash_detected}
          />

          {triage.crash_detected && bypassed && (
            <section className="border-l-[4px] border-[#bf3922] bg-[#f7eae7] p-5">
              <h3 className="text-[15.5px] font-semibold text-[#3e2022]">
                Skipped closer hospital at 0 capacity
              </h3>
              <p className="mt-1 text-[13.5px] leading-relaxed text-[#5e3230]">
                {bypassed.facility.name} is{' '}
                <span className="tabular font-mono font-medium">
                  {bypassed.eta_from_scene_min.toFixed(1)} min
                </span>{' '}
                away, but reports 0 available trauma beds. Dispatch routed{' '}
                {dispatch.selected_ambulance.callsign} directly to{' '}
                {dispatch.selected_hospital.name} so the patient is not turned
                away.
              </p>
            </section>
          )}

          {lastAlert && (
            <section className="bg-[#ffffff] p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[15.5px] font-semibold text-[#282828]">
                  Telegram Dispatch Alert
                </h2>
                <span className="tabular font-mono text-[12px] text-[#7f7a72]">
                  {lastAlert.sentAt} · {lastAlert.sent ? 'Sent live' : 'Preview'}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-[#5c5852]">
                {lastAlert.statusText}
              </p>
              <pre className="mt-3 whitespace-pre-wrap bg-[#f4f1ec] p-3.5 font-mono text-[12px] leading-relaxed text-[#282828]">
                {lastAlert.previewText}
              </pre>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href={lastAlert.appleMapsUrl || mapLinks.appleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-[#282828] px-3 py-2 text-[12.5px] font-medium text-[#f4f1ec] hover:bg-[#3a3632]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Apple Maps (Full Route)</span>
                </a>
                <a
                  href={lastAlert.googleMapsUrl || mapLinks.googleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-[2px] bg-[#304f6e] px-3 py-2 text-[12.5px] font-medium text-[#f4f1ec] hover:bg-[#253f59]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Google Maps (Full Route)</span>
                </a>
              </div>
            </section>
          )}

          <section className="bg-[#ffffff] p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-[17px] font-semibold text-[#282828]">
                  Which Hospitals Have Free Beds
                </h2>
                <p className="mt-0.5 text-[13px] text-[#7f7a72]">
                  Open Hospital Beds on a second tab or phone to drop any bed
                  count to 0 and watch rerouting live
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenHospitalPortal}
                className="text-[13px] font-medium text-[#024442] hover:underline"
              >
                Open Hospital Beds
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {dispatch.hospital_candidates.map((cand) => {
                const isSelected = triage.crash_detected && cand.selected
                const isFull = cand.bypassed
                return (
                  <div
                    key={cand.facility.id}
                    className={`border-l-[3px] p-4 ${
                      isFull
                        ? 'border-[#bf3922] bg-[#f7eae7]'
                        : isSelected
                          ? 'border-[#024442] bg-[#e6efec]'
                          : 'border-[#d8d1c5] bg-[#f4f1ec]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[14.5px] font-semibold text-[#282828]">
                        {cand.facility.name}
                      </span>
                      <span
                        className="tabular font-mono text-[12px] font-medium"
                        style={{
                          color: isFull
                            ? '#bf3922'
                            : isSelected
                              ? '#024442'
                              : '#5c5852',
                        }}
                      >
                        {cand.eta_from_scene_min.toFixed(1)} min
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] text-[#5c5852]">
                      {cand.facility.trauma_label} ·{' '}
                      {isFull
                        ? '0 free beds (skipped)'
                        : `${cand.facility.available_trauma_beds} free beds ready${isSelected ? ' — assigned' : ''}`}
                    </p>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="bg-[#ffffff] p-6">
            <h2 className="text-[17px] font-semibold text-[#282828]">
              What Just Happened Live
            </h2>
            <ul className="mt-4 space-y-2.5">
              {events.slice(0, 8).map((ev) => (
                <li
                  key={ev.id}
                  className="flex items-start gap-3 text-[13.5px]"
                >
                  <span className="tabular mt-0.5 shrink-0 font-mono text-[12px] text-[#7f7a72]">
                    {ev.time}
                  </span>
                  <span
                    className="mt-[7px] inline-block h-2 w-2 shrink-0 rounded-[1px]"
                    style={{ backgroundColor: EVENT_COLORS[ev.kind] }}
                  />
                  <span className="text-[#282828]">{ev.text}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="flex flex-col gap-6 lg:col-span-4">
          <section className="bg-[#ffffff] p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[17px] font-semibold text-[#282828]">
                  First Hour Clock
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#7f7a72]">
                  First 60 minutes save lives
                </p>
              </div>
              <div className="flex items-center gap-2 text-[13px] font-semibold text-[#282828]">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-[1px]"
                  style={{ backgroundColor: triageColor }}
                />
                <span>{plainTriageLabel(triage.triage_level)}</span>
              </div>
            </div>

            <div className="mt-5 flex items-baseline justify-between gap-4">
              <span
                className="tabular font-mono text-[44px] font-semibold leading-none"
                style={{
                  color: triage.crash_detected ? '#282828' : '#7f7a72',
                }}
              >
                {formatClock(goldenHourSeconds)}
              </span>
              <div className="text-right">
                <div className="tabular font-mono text-[22px] font-semibold text-[#282828]">
                  {triage.severity_score}
                  <span className="text-[13px] font-normal text-[#7f7a72]">
                    {' '}
                    / 100
                  </span>
                </div>
                <div className="text-[12px] text-[#7f7a72]">Danger score</div>
              </div>
            </div>

            <div className="mt-6">
              <h3 className="text-[12.5px] font-medium text-[#7f7a72]">
                What may be hurt
              </h3>
              <ul className="mt-2.5 space-y-2 text-[13.5px] text-[#282828]">
                {triage.estimated_injury_profile.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span
                      className="mt-[8px] inline-block h-1.5 w-1.5 shrink-0 rounded-[1px]"
                      style={{ backgroundColor: triageColor }}
                    />
                    <span>{plainInjury(item)}</span>
                  </li>
                ))}
              </ul>
            </div>

            {triage.crash_detected && (
              <button
                type="button"
                onClick={onOpenFirstAid}
                className="mt-6 inline-flex w-full items-center justify-between rounded-[2px] bg-[#bf3922] px-4 py-3 text-[13.5px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
              >
                <span>Open phone first-aid guide</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </section>

          <section className="bg-[#ffffff] p-6">
            <h2 className="text-[17px] font-semibold text-[#282828]">
              Who Is Coming to Help
            </h2>

            <div className="mt-4 space-y-3.5">
              <div className="bg-[#f4f1ec] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[14.5px] font-semibold text-[#282828]">
                    {dispatch.selected_ambulance.callsign}
                  </span>
                  <span className="tabular font-mono text-[12px] font-medium text-[#304f6e]">
                    {dispatch.eta.ambulance_to_scene_min.toFixed(1)} min away
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-[#5c5852]">
                  {plainCareTier(dispatch.selected_ambulance.tier)}
                </p>
              </div>

              <div className="bg-[#e6efec] p-4">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[14.5px] font-semibold text-[#282828]">
                    {dispatch.selected_hospital.name}
                  </span>
                  <span className="tabular font-mono text-[12px] font-medium text-[#024442]">
                    {dispatch.eta.scene_to_hospital_min.toFixed(1)} min ride
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-[#35544e]">
                  {dispatch.selected_hospital.available_trauma_beds} free trauma
                  beds
                </p>

                <div className="mt-3">
                  {reservation && reservation.confirmed ? (
                    <div className="flex items-center gap-2 bg-[#024442] px-3 py-2 text-[12.5px] font-medium text-[#f4f1ec]">
                      <Check className="h-4 w-4 shrink-0" />
                      <span>Bed held ({reservation.confirmation_code})</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={reserving || !triage.crash_detected}
                      onClick={() => onConfirmReservation()}
                      className={`w-full rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
                        triage.crash_detected
                          ? 'bg-[#024442] text-[#f4f1ec] hover:bg-[#035956]'
                          : 'cursor-not-allowed bg-[#d8d1c5] text-[#7f7a72]'
                      }`}
                    >
                      {reserving ? 'Holding bed' : 'Hold a hospital bed now'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 space-y-2 text-[13px]">
              <div className="flex justify-between">
                <span className="text-[#5c5852]">Drive to crash</span>
                <span className="tabular font-mono text-[#282828]">
                  {dispatch.eta.ambulance_to_scene_min.toFixed(1)} min
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5c5852]">Drive to hospital</span>
                <span className="tabular font-mono text-[#282828]">
                  {dispatch.eta.scene_to_hospital_min.toFixed(1)} min
                </span>
              </div>
              <div className="flex justify-between pt-1.5 font-semibold">
                <span className="text-[#282828]">Total arrival time</span>
                <span className="tabular font-mono text-[#282828]">
                  {dispatch.eta.total_golden_hour_arrival_min.toFixed(1)} min
                </span>
              </div>
              <div className="flex justify-between pt-1 text-[13.5px] font-semibold">
                <span className="text-[#024442]">Time saved</span>
                <span className="tabular font-mono text-[#024442]">
                  {dispatch.eta.minutes_saved.toFixed(1)} min faster
                </span>
              </div>
            </div>

            {/* Live Apple & Google Maps Turn-by-Turn Navigation */}
            <div className="mt-6 bg-[#f4f1ec] p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13.5px] font-semibold text-[#282828]">
                  Live Phone Navigation
                </h3>
                <button
                  type="button"
                  onClick={() => setNavQrOpen(true)}
                  className="inline-flex items-center gap-1 rounded-[2px] bg-[#ffffff] px-2.5 py-1 text-[12px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>Nav QR</span>
                </button>
              </div>

              <div
                className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                role="group"
                aria-label="Navigation route mode"
              >
                <button
                  type="button"
                  onClick={() => setNavMode('crash')}
                  className={`rounded-[2px] px-2.5 py-2 text-[12px] font-medium ${
                    navMode === 'crash'
                      ? 'bg-[#282828] text-[#f4f1ec]'
                      : 'bg-[#e3d9c7] text-[#5c5852] hover:text-[#282828]'
                  }`}
                >
                  To Crash Scene
                </button>
                <button
                  type="button"
                  onClick={() => setNavMode('full')}
                  className={`rounded-[2px] px-2.5 py-2 text-[12px] font-medium ${
                    navMode === 'full'
                      ? 'bg-[#282828] text-[#f4f1ec]'
                      : 'bg-[#e3d9c7] text-[#5c5852] hover:text-[#282828]'
                  }`}
                >
                  Full Golden-Hour Route
                </button>
              </div>

              <div className="mt-3 space-y-2">
                {orderedNavButtons.map((btn) => (
                  <a
                    key={btn.id}
                    href={btn.url}
                    target="_blank"
                    rel="noreferrer"
                    className={`flex w-full items-center justify-between rounded-[2px] px-3.5 py-2.5 text-[13px] font-medium transition-colors ${
                      btn.primary
                        ? 'bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632]'
                        : 'bg-[#ffffff] text-[#282828] hover:bg-[#e3d9c7]'
                    }`}
                  >
                    <span>{btn.label}</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>

              <p className="tabular mt-2.5 font-mono text-[11px] text-[#7f7a72]">
                {navMode === 'full'
                  ? `Crash ${telemetry.crash_lat.toFixed(4)},${telemetry.crash_lng.toFixed(4)} → ${dispatch.selected_hospital.name} ${activeDestLat.toFixed(4)},${activeDestLng.toFixed(4)}`
                  : `Destination: ${activeDestLat.toFixed(4)}, ${activeDestLng.toFixed(4)}`}
              </p>
            </div>
          </section>
        </aside>
      </div>

      {/* Calm production data transparency note */}
      <footer className="mx-auto max-w-[1440px] px-5 pb-10 text-[12px] text-[#7f7a72] lg:px-10">
        Hospitals and street routes pull live from OpenStreetMap Overpass and
        OSRM. Initial ER bed counts and ambulance standby positions reflect
        live desk inputs until connected to municipal CAD or hospital HMS feeds.
      </footer>

      {/* Navigation QR Code Modal */}
      {navQrOpen && (
        <div
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#282828]/55 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Scan navigation QR code"
          onClick={() => setNavQrOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-[#ffffff] p-6 sm:p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-[20px] font-semibold text-[#282828]">
                  Scan to Navigate on Phone
                </h2>
                <p className="mt-1 text-[13px] text-[#5c5852]">
                  {navMode === 'full'
                    ? `Full Golden-Hour Route: Crash → ${dispatch.selected_hospital.name}`
                    : `Direct Route: To Crash Scene (${telemetry.location_label})`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNavQrOpen(false)}
                aria-label="Close navigation QR dialog"
                className="rounded-[2px] bg-[#f4f1ec] p-2 text-[#5c5852] hover:bg-[#e3d9c7]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="bg-[#f4f1ec] p-5 text-center">
                <div className="mx-auto inline-block bg-[#ffffff] p-3">
                  <QRCodeSVG
                    value={mapLinks.appleUrl}
                    size={148}
                    bgColor="#ffffff"
                    fgColor="#282828"
                    level="M"
                  />
                </div>
                <div className="mt-3 text-[14.5px] font-semibold text-[#282828]">
                  Apple Maps
                </div>
                <a
                  href={mapLinks.appleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-[#282828] hover:underline"
                >
                  <span>Open link</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="bg-[#f4f1ec] p-5 text-center">
                <div className="mx-auto inline-block bg-[#ffffff] p-3">
                  <QRCodeSVG
                    value={mapLinks.googleUrl}
                    size={148}
                    bgColor="#ffffff"
                    fgColor="#282828"
                    level="M"
                  />
                </div>
                <div className="mt-3 text-[14.5px] font-semibold text-[#282828]">
                  Google Maps
                </div>
                <a
                  href={mapLinks.googleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-[#304f6e] hover:underline"
                >
                  <span>Open link</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
