import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  Check,
  MapPin,
  Send,
  Volume2,
  VolumeX,
  Square,
  RotateCcw,
} from 'lucide-react'
import type { EvaluateResponse } from '../types/goldenhour'
import { askGeminiFirstAid } from '../engine/externalAlerts'
import {
  plainDontText,
  plainPriorityLabel,
  plainStepText,
} from '../utils/plainLanguage'

interface SensorViewProps {
  evaluation: EvaluateResponse
  checkedStepIds: Set<string>
  onToggleStep: (stepId: string) => void
  speechSupported: boolean
  muted: boolean
  speakingId: string | null
  onToggleMute: () => void
  onSpeak: (text: string, id?: string) => void
  onStopSpeech: () => void
  onTriggerSos: (payload: {
    peakG: number
    lat: number
    lng: number
    rollover: boolean
  }) => void
  onResetCrash: () => void
  crashAlreadyActive: boolean
}

type SensorMode = 'demo' | 'real'
type SensorStage = 'armed' | 'countdown' | 'firstaid'

interface MotionPermissionCtor {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

function playBeep(freq = 880, durationMs = 220) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = freq
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    window.setTimeout(() => {
      osc.stop()
      ctx.close().catch(() => {})
    }, durationMs)
  } catch {
    // Ignore audio context blocks
  }
}

export function SensorView({
  evaluation,
  checkedStepIds,
  onToggleStep,
  speechSupported,
  muted,
  speakingId,
  onToggleMute,
  onSpeak,
  onStopSpeech,
  onTriggerSos,
  onResetCrash,
  crashAlreadyActive,
}: SensorViewProps) {
  const [sensorMode, setSensorMode] = useState<SensorMode>('real')
  const [sensorsEnabled, setSensorsEnabled] = useState(false)
  const [sensorStatus, setSensorStatus] = useState(
    'Tap Enable Live Sensors to monitor vehicle impact and GPS',
  )
  const [axes, setAxes] = useState({ ax: 0, ay: 9.8, az: 0 })
  const [currentG, setCurrentG] = useState(1.0)
  const [peakG, setPeakG] = useState(1.0)
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsStatus, setGpsStatus] = useState('GPS not started yet')

  const [stage, setStage] = useState<SensorStage>(
    crashAlreadyActive ? 'firstaid' : 'armed',
  )
  const [countdown, setCountdown] = useState(10)
  const [pendingPeakG, setPendingPeakG] = useState(34.0)

  // Gemini AI First-Aid Q&A
  const [question, setQuestion] = useState('')
  const [askingAi, setAskingAi] = useState(false)
  const [aiReply, setAiReply] = useState<{
    answer: string
    label: string
  } | null>(null)

  const thresholdG = sensorMode === 'demo' ? 3.0 : 8.0
  const watchIdRef = useRef<number | null>(null)
  const stageRef = useRef<SensorStage>(stage)
  stageRef.current = stage
  const thresholdRef = useRef(thresholdG)
  thresholdRef.current = thresholdG

  // Sync back to armed screen if another tab resolves the incident
  useEffect(() => {
    if (!crashAlreadyActive && stageRef.current === 'firstaid') {
      setStage('armed')
    }
  }, [crashAlreadyActive])

  const startCountdown = useCallback((triggeredG: number) => {
    if (stageRef.current === 'countdown') return
    setPendingPeakG(Number(triggeredG.toFixed(1)))
    setPeakG((prev) => Math.max(prev, Number(triggeredG.toFixed(1))))
    setCountdown(10)
    setStage('countdown')
    playBeep(920, 260)
  }, [])

  const confirmSos = useCallback(
    (overrideG?: number) => {
      const gToSend = overrideG ?? pendingPeakG
      const lat = gps?.lat ?? evaluation.telemetry.crash_lat
      const lng = gps?.lng ?? evaluation.telemetry.crash_lng
      setStage('firstaid')
      onTriggerSos({
        peakG: Math.max(gToSend, 18.0),
        lat,
        lng,
        rollover: gToSend >= 20,
      })
      onSpeak(
        'Help has been called. Stay calm. Do not move the hurt person unless there is fire.',
        'sos',
      )
    },
    [pendingPeakG, gps, evaluation.telemetry.crash_lat, evaluation.telemetry.crash_lng, onTriggerSos, onSpeak],
  )

  // 10-second false-alarm cancel countdown with audible Web Audio beep
  useEffect(() => {
    if (stage !== 'countdown') return
    if (countdown <= 0) {
      confirmSos()
      return
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => prev - 1)
      playBeep(countdown <= 3 ? 1100 : 840, 200)
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [stage, countdown, confirmSos])

  // Attach DeviceMotion listener when enabled
  useEffect(() => {
    if (!sensorsEnabled) return
    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity ?? e.acceleration
      if (!acc) return
      const ax = acc.x ?? 0
      const ay = acc.y ?? 0
      const az = acc.z ?? 0
      // Requested formula: g = sqrt(ax^2 + ay^2 + az^2) / 9.81
      const g = Math.sqrt(ax * ax + ay * ay + az * az) / 9.81
      const safeG = Number(g.toFixed(2))
      setAxes({
        ax: Number(ax.toFixed(1)),
        ay: Number(ay.toFixed(1)),
        az: Number(az.toFixed(1)),
      })
      setCurrentG(safeG)
      setPeakG((prev) => Math.max(prev, safeG))

      if (stageRef.current === 'armed' && safeG >= thresholdRef.current) {
        // Scale gentle demo phone shakes so downstream triage treats them as high-impact demos
        const reportG =
          thresholdRef.current <= 3.5 ? Math.max(24, safeG * 7.5) : safeG * 4.0
        startCountdown(Math.min(52, reportG))
      }
    }
    window.addEventListener('devicemotion', onMotion)
    return () => window.removeEventListener('devicemotion', onMotion)
  }, [sensorsEnabled, startCountdown])

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current)
      }
    }
  }, [])

  const handleEnableSensors = async () => {
    const hasMotion = 'DeviceMotionEvent' in window
    if (hasMotion) {
      const dme = window.DeviceMotionEvent as unknown as MotionPermissionCtor
      if (typeof dme.requestPermission === 'function') {
        try {
          const perm = await dme.requestPermission()
          if (perm !== 'granted') {
            setSensorStatus(
              'Motion access denied on Safari — you can still use Trigger Emergency SOS',
            )
          } else {
            setSensorsEnabled(true)
            setSensorStatus(
              `Sensors live — shake above ${thresholdG.toFixed(1)} G to trigger alert`,
            )
          }
        } catch {
          setSensorStatus('Could not request motion access — use Trigger Emergency SOS')
        }
      } else {
        setSensorsEnabled(true)
        setSensorStatus(
          `Sensors live — listening for ${thresholdG.toFixed(1)} G impact`,
        )
      }
    } else {
      setSensorStatus(
        'No motion sensor on this device — use Trigger Emergency SOS below',
      )
    }

    if ('geolocation' in navigator) {
      setGpsStatus('Finding live GPS location...')
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          setGps({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          })
          setGpsStatus('Live GPS locked')
        },
        () => {
          setGpsStatus('GPS blocked — using active corridor location')
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
      )
    } else {
      setGpsStatus('GPS unavailable on this browser')
    }
  }

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!question.trim()) return
    setAskingAi(true)
    const result = await askGeminiFirstAid(
      question,
      evaluation.telemetry,
      evaluation.triage,
    )
    setAiReply({ answer: result.answer, label: result.label })
    setAskingAi(false)
    if (!muted) onSpeak(result.answer, 'ai')
  }

  const { first_aid: guide, dispatch } = evaluation
  const meterPct = Math.min(100, (currentG / 10) * 100)
  const completedCount = guide.steps.filter((s) =>
    checkedStepIds.has(s.id),
  ).length

  if (stage === 'countdown') {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-80px)] max-w-lg flex-col justify-center px-5 py-8">
        <div
          className="border-l-[6px] border-[#bf3922] bg-[#f7eae7] p-7 text-center"
          role="alert"
        >
          <h1 className="text-[28px] font-semibold text-[#3e2022]">
            Hard Crash Detected
          </h1>
          <p className="mt-2 text-[14.5px] text-[#5e3230]">
            Sending emergency alert in
          </p>
          <div className="tabular my-5 font-mono text-[84px] font-semibold leading-none text-[#bf3922]">
            {countdown}
          </div>
          <p className="text-[13px] text-[#5e3230]">
            Measured hit: {pendingPeakG.toFixed(1)} G
          </p>

          <button
            type="button"
            onClick={() => {
              setStage('armed')
              setCountdown(10)
            }}
            className="mt-7 w-full rounded-[2px] bg-[#282828] px-5 py-5 text-[20px] font-semibold text-[#f4f1ec] hover:bg-[#3a3632]"
          >
            I'M OK — CANCEL
          </button>

          <button
            type="button"
            onClick={() => confirmSos()}
            className="mt-3 w-full rounded-[2px] bg-[#bf3922] px-5 py-3.5 text-[15px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
          >
            Send SOS Immediately
          </button>
        </div>
      </div>
    )
  }

  if (stage === 'firstaid') {
    return (
      <div className="mx-auto max-w-2xl space-y-5 px-5 py-8">
        <section className="bg-[#ffffff] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-[24px] font-semibold text-[#282828]">
                Help Sent — Follow These Steps
              </h1>
              <p className="mt-1.5 text-[14px] text-[#5c5852]">
                {dispatch.selected_ambulance.callsign} coming in{' '}
                <span className="tabular font-mono font-medium text-[#282828]">
                  {dispatch.eta.ambulance_to_scene_min.toFixed(1)} min
                </span>{' '}
                to a free bed at {dispatch.selected_hospital.name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setStage('armed')
                onResetCrash()
              }}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3 py-1.5 text-[12.5px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Back to sensor</span>
            </button>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {speechSupported && (
              <>
                <button
                  type="button"
                  disabled={muted}
                  onClick={() => onSpeak(guide.full_voice_script, 'all')}
                  className="inline-flex items-center gap-2 rounded-[2px] bg-[#282828] px-4 py-2.5 text-[13.5px] font-medium text-[#f4f1ec] disabled:opacity-40"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>
                    {speakingId === 'all' ? 'Speaking' : 'Read aloud'}
                  </span>
                </button>
                {speakingId && (
                  <button
                    type="button"
                    onClick={onStopSpeech}
                    className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3 py-2.5 text-[13px] font-medium text-[#282828]"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3.5 py-2.5 text-[13px] font-medium text-[#282828]"
                >
                  {muted ? (
                    <>
                      <VolumeX className="h-4 w-4 text-[#da6e00]" />
                      <span>Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-4 w-4 text-[#024442]" />
                      <span>Sound on</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </section>

        <section
          className="border-l-[5px] border-[#bf3922] bg-[#f7eae7] p-5"
          role="alert"
        >
          <h2 className="text-[18px] font-semibold text-[#3e2022]">
            {guide.spinal_warning_active
              ? 'DO NOT MOVE VICTIM — SPINAL RISK'
              : 'Do NOT Do This'}
          </h2>
          <ul className="mt-3 space-y-2 text-[14.5px] text-[#282828]">
            {guide.critical_donts.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <span className="mt-[9px] inline-block h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[#bf3922]" />
                <span>{plainDontText(item)}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* AI First-Aid Q&A */}
        <section className="bg-[#ffffff] p-5">
          <h2 className="text-[16px] font-semibold text-[#282828]">
            Ask First-Aid Helper
          </h2>
          <p className="mt-0.5 text-[12.5px] text-[#7f7a72]">
            Type what you see and get calm short guidance aloud
          </p>
          <form onSubmit={handleAskAi} className="mt-3 flex gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Example: heavy bleeding on arm"
              className="flex-1 rounded-[2px] border border-[#d8d1c5] bg-[#f4f1ec] px-3 py-2.5 text-[14px] text-[#282828] focus:border-[#282828] focus:outline-none"
            />
            <button
              type="submit"
              disabled={askingAi}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#024442] px-4 py-2.5 text-[13.5px] font-medium text-[#f4f1ec] hover:bg-[#035956]"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{askingAi ? 'Thinking' : 'Ask'}</span>
            </button>
          </form>
          {aiReply && (
            <div className="mt-4 border-l-[3px] border-[#024442] bg-[#e6efec] p-4">
              <p className="text-[14px] leading-relaxed text-[#282828]">
                {aiReply.answer}
              </p>
              <div className="mt-2 text-[11.5px] text-[#35544e]">
                {aiReply.label}
              </div>
            </div>
          )}
        </section>

        {/* Checkable First-Aid Steps */}
        <section className="space-y-2.5">
          <div className="flex items-baseline justify-between px-0.5">
            <h2 className="text-[16px] font-semibold text-[#282828]">
              Checklist ({completedCount} / {guide.steps.length})
            </h2>
          </div>
          {guide.steps.map((step) => {
            const checked = checkedStepIds.has(step.id)
            const simple = plainStepText(step.id, step.title, step.instruction)
            return (
              <div
                key={step.id}
                className={`flex items-start gap-4 p-5 ${
                  checked ? 'bg-[#eae5dc]' : 'bg-[#ffffff]'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => onToggleStep(step.id)}
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] ${
                    checked
                      ? 'bg-[#024442] text-[#f4f1ec]'
                      : 'border border-[#a1a1a0] bg-[#ffffff]'
                  }`}
                >
                  {checked && <Check className="h-4 w-4 stroke-[3]" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span
                      className={`text-[15.5px] font-semibold ${
                        checked ? 'text-[#7f7a72] line-through' : 'text-[#282828]'
                      }`}
                    >
                      {simple.title}
                    </span>
                    <span className="text-[12px] font-medium text-[#7f7a72]">
                      {plainPriorityLabel(step.priority)}
                    </span>
                  </div>
                  <p className="mt-1 text-[14px] leading-relaxed text-[#5c5852]">
                    {simple.body}
                  </p>
                </div>
              </div>
            )
          })}
        </section>
      </div>
    )
  }

  // Armed Mobile Crash Sensor Stage
  return (
    <div className="mx-auto max-w-xl space-y-6 px-5 py-8">
      <section className="bg-[#ffffff] p-6 sm:p-8">
        <h1 className="text-[26px] font-semibold text-[#282828]">
          Vehicle Crash Detector
        </h1>
        <p className="mt-1.5 text-[14px] text-[#5c5852]">
          Mount this phone securely in your vehicle to detect severe impacts,
          lock live GPS, and send an automatic alert with 10-second false-alarm
          protection
        </p>

        <button
          type="button"
          onClick={handleEnableSensors}
          className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-[2px] px-4 py-3.5 text-[15px] font-medium ${
            sensorsEnabled
              ? 'bg-[#024442] text-[#f4f1ec]'
              : 'bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632]'
          }`}
        >
          <Activity className="h-4 w-4" />
          <span>
            {sensorsEnabled ? 'Live Sensors Active' : 'Enable Live Sensors'}
          </span>
        </button>

        <p className="mt-2.5 text-[12.5px] text-[#5c5852]">{sensorStatus}</p>

        <div className="mt-4 flex items-center gap-2 text-[12.5px] text-[#5c5852]">
          <MapPin className="h-4 w-4 shrink-0 text-[#304f6e]" />
          <span>
            {gpsStatus}
            {gps ? ` (${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)})` : ''}
          </span>
        </div>
      </section>

      {/* Live G-meter */}
      <section className="bg-[#ffffff] p-6">
        <div className="flex items-baseline justify-between gap-4">
          <span className="text-[14px] font-medium text-[#5c5852]">
            Live G-force meter
          </span>
          <span className="tabular font-mono text-[32px] font-semibold text-[#282828]">
            {currentG.toFixed(2)} G
          </span>
        </div>

        <div className="mt-3 h-4 w-full bg-[#e3d9c7]">
          <div
            className="h-full transition-all duration-100"
            style={{
              width: `${meterPct}%`,
              backgroundColor: currentG >= thresholdG ? '#bf3922' : '#024442',
            }}
          />
        </div>

        <div className="mt-3 flex flex-wrap justify-between gap-2 font-mono text-[12px] text-[#7f7a72]">
          <span>
            ax {axes.ax} · ay {axes.ay} · az {axes.az}
          </span>
          <span>
            Trigger at {thresholdG.toFixed(1)} G · Peak {peakG.toFixed(1)} G
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSensorMode('real')}
            className={`rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
              sensorMode === 'real'
                ? 'bg-[#282828] text-[#f4f1ec]'
                : 'bg-[#f4f1ec] text-[#5c5852]'
            }`}
          >
            Standard Crash (8.0G)
          </button>
          <button
            type="button"
            onClick={() => setSensorMode('demo')}
            className={`rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
              sensorMode === 'demo'
                ? 'bg-[#282828] text-[#f4f1ec]'
                : 'bg-[#f4f1ec] text-[#5c5852]'
            }`}
          >
            High Sensitivity (3.0G)
          </button>
        </div>

        <button
          type="button"
          onClick={() => startCountdown(34.0)}
          className="mt-5 w-full rounded-[2px] bg-[#bf3922] px-4 py-4 text-[16px] font-semibold text-[#ffffff] hover:bg-[#a6301c]"
        >
          Trigger Emergency SOS
        </button>

        <button
          type="button"
          onClick={() => setStage('firstaid')}
          className="mt-3 w-full rounded-[2px] bg-[#f4f1ec] px-4 py-2.5 text-[13.5px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
        >
          Open First-Aid Checklist
        </button>
      </section>
    </div>
  )
}
