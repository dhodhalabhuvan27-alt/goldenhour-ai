import { Play, Pause, RotateCcw, Smartphone } from 'lucide-react'
import type {
  ConsciousnessStatus,
  DemoPhase,
  EvaluateResponse,
  ImpactMetrics,
  ScenarioPreset,
  TelemetryInput,
} from '../types/goldenhour'
import {
  plainCareTier,
  plainImpactWord,
  plainPresetDesc,
  plainPresetName,
  plainPresetOutcome,
  plainTriageLabel,
} from '../utils/plainLanguage'

interface ScenarioLabProps {
  presets: ScenarioPreset[]
  telemetry: TelemetryInput
  evaluation: EvaluateResponse
  impact: ImpactMetrics
  loggedMinutesSaved: number | null
  demoRunning: boolean
  demoCompleted: boolean
  demoElapsedSec: number
  demoDurationSec: number
  demoProgressPct: number
  demoCurrentPhase: DemoPhase
  demoPhases: DemoPhase[]
  onStartDemo: () => void
  onPauseDemo: () => void
  onResumeDemo: () => void
  onResetDemo: () => void
  onJumpToPhase: (phaseId: string) => void
  onApplyPreset: (preset: ScenarioPreset) => void
  onUpdateTelemetry: (patch: Partial<TelemetryInput>) => void
  motionSupported: boolean
  motionActive: boolean
  motionStatus: string
  onToggleMotion: () => void
}

const CONSCIOUSNESS_OPTIONS: { value: ConsciousnessStatus; label: string }[] = [
  { value: 'responsive', label: 'Awake' },
  { value: 'unknown', label: 'Not sure' },
  { value: 'unresponsive', label: 'Not waking up' },
]

export function ScenarioLab({
  presets,
  telemetry,
  evaluation,
  impact,
  loggedMinutesSaved,
  demoRunning,
  demoCompleted,
  demoElapsedSec,
  demoDurationSec,
  demoProgressPct,
  demoCurrentPhase,
  demoPhases,
  onStartDemo,
  onPauseDemo,
  onResumeDemo,
  onResetDemo,
  onJumpToPhase,
  onApplyPreset,
  onUpdateTelemetry,
  motionSupported,
  motionActive,
  motionStatus,
  onToggleMotion,
}: ScenarioLabProps) {
  const { triage, dispatch } = evaluation

  return (
    <div className="mx-auto max-w-[1440px] space-y-8 px-5 py-10 lg:px-10">
      {/* Impact KPIs */}
      <section className="bg-[#ffffff] p-6 sm:p-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-[24px] font-semibold text-[#282828]">
              How Much Time We Save
            </h1>
            <p className="mt-1 text-[13.5px] text-[#7f7a72]">
              Numbers from{' '}
              <span className="tabular font-mono font-medium text-[#282828]">
                {impact.simulated_incidents_analyzed}
              </span>{' '}
              practice crash tests
            </p>
          </div>
          {loggedMinutesSaved !== null && (
            <span className="text-[13px] font-medium text-[#024442]">
              Last demo saved {loggedMinutesSaved.toFixed(1)} min
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
          <div>
            <div className="tabular font-mono text-[34px] font-semibold text-[#282828]">
              {impact.avg_dispatch_seconds.toFixed(1)}s
            </div>
            <div className="mt-1 text-[13px] text-[#5c5852]">
              Time to send ambulance
            </div>
          </div>

          <div>
            <div className="tabular font-mono text-[34px] font-semibold text-[#024442]">
              {impact.golden_hour_minutes_saved.toFixed(1)} min
            </div>
            <div className="mt-1 text-[13px] text-[#5c5852]">
              Faster than a normal call
            </div>
          </div>

          <div>
            <div className="tabular font-mono text-[34px] font-semibold text-[#304f6e]">
              {impact.bed_match_accuracy_pct.toFixed(1)}%
            </div>
            <div className="mt-1 text-[13px] text-[#5c5852]">
              Right free bed found
            </div>
          </div>

          <div>
            <div className="tabular font-mono text-[34px] font-semibold text-[#da6e00]">
              +{impact.survival_probability_lift_pct.toFixed(1)}%
            </div>
            <div className="mt-1 text-[13px] text-[#5c5852]">
              Better chance to survive
            </div>
          </div>
        </div>
      </section>

      {/* Judge Demo Mode Timeline */}
      <section className="bg-[#ffffff] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-[19px] font-semibold text-[#282828]">
              Watch a Full Rescue Story
            </h2>
            <p className="mt-1 text-[13.5px] text-[#7f7a72]">
              A 75-second automatic show from safe driving to saving a life
            </p>
          </div>

          <div className="flex items-center gap-2">
            {demoRunning ? (
              <button
                type="button"
                onClick={onPauseDemo}
                className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#e3d9c7] px-4 py-2 text-[13px] font-medium text-[#282828] hover:bg-[#d8ccb6]"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            ) : demoElapsedSec > 0 && !demoCompleted ? (
              <button
                type="button"
                onClick={onResumeDemo}
                className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#bf3922] px-4 py-2 text-[13px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Keep watching</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartDemo}
                className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#bf3922] px-4 py-2 text-[13px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>{demoCompleted ? 'Watch again' : 'Watch Demo'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onResetDemo}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3.5 py-2 text-[13px] font-medium text-[#5c5852] hover:bg-[#e3d9c7] hover:text-[#282828]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Start over</span>
            </button>
          </div>
        </div>

        <div className="mt-6">
          <div className="mb-2 flex justify-between text-[12.5px] text-[#5c5852]">
            <span>{demoCurrentPhase.title}</span>
            <span className="tabular font-mono">
              {Math.floor(demoElapsedSec)}s / {demoDurationSec}s
            </span>
          </div>
          <div className="h-2 w-full bg-[#e3d9c7]">
            <div
              className="h-full bg-[#bf3922] transition-all duration-200"
              style={{ width: `${demoProgressPct}%` }}
            />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {demoPhases.map((phase) => {
            const isCurrent = demoCurrentPhase.id === phase.id
            const isDone = demoElapsedSec >= phase.endSec || demoCompleted
            return (
              <button
                key={phase.id}
                type="button"
                onClick={() => onJumpToPhase(phase.id)}
                className={`border-l-[3px] p-4 text-left transition-colors ${
                  isCurrent
                    ? 'border-[#bf3922] bg-[#f7eae7]'
                    : isDone
                      ? 'border-[#024442] bg-[#e6efec]'
                      : 'border-[#d8d1c5] bg-[#f4f1ec] hover:bg-[#e3d9c7]'
                }`}
              >
                <div className="text-[13.5px] font-semibold text-[#282828]">
                  {phase.title}
                </div>
                <div className="mt-1 text-[12.5px] text-[#5c5852]">
                  {phase.caption}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Preset Scenarios */}
      <section className="space-y-3">
        <div>
          <h2 className="text-[19px] font-semibold text-[#282828]">
            Pick an Example Crash
          </h2>
          <p className="mt-0.5 text-[13.5px] text-[#7f7a72]">
            Tap any story to see the 3D city, ambulance, hospital, and help
            steps change
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {presets.map((preset) => {
            const active = telemetry.scenario_id === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset)}
                className={`border-l-[3px] p-5 text-left transition-colors ${
                  active
                    ? 'border-[#bf3922] bg-[#e3d9c7]'
                    : 'border-[#d8d1c5] bg-[#ffffff] hover:bg-[#ebe6dc]'
                }`}
              >
                <div className="text-[15.5px] font-semibold text-[#282828]">
                  {plainPresetName(preset.id, preset.name)}
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#5c5852]">
                  {plainPresetDesc(preset.id, preset.description)}
                </p>
                <p className="mt-3 text-[12.5px] font-medium text-[#282828]">
                  {plainPresetOutcome(preset.id, preset.expected_highlight)}
                </p>
              </button>
            )
          })}
        </div>
      </section>

      {/* Manual Sliders + Result */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="bg-[#ffffff] p-6 sm:p-8 lg:col-span-7">
          <h2 className="text-[19px] font-semibold text-[#282828]">
            Test Your Own Crash
          </h2>
          <p className="mt-0.5 text-[13.5px] text-[#7f7a72]">
            Slide these bars and watch what the app decides right away
          </p>

          <div className="mt-6 space-y-6">
            <div>
              <div className="mb-2 flex justify-between text-[13.5px]">
                <label htmlFor="slider-g" className="text-[#5c5852]">
                  How hard the car hit
                </label>
                <span className="tabular font-mono font-medium text-[#282828]">
                  {telemetry.impact_g_force.toFixed(1)} G ·{' '}
                  {plainImpactWord(telemetry.impact_g_force)}
                </span>
              </div>
              <input
                id="slider-g"
                type="range"
                min={0}
                max={60}
                step={0.5}
                value={telemetry.impact_g_force}
                onChange={(e) =>
                  onUpdateTelemetry({
                    impact_g_force: Number(e.target.value),
                    scenario_id: 'custom',
                  })
                }
                className="gh-slider"
              />
            </div>

            <div>
              <div className="mb-2 flex justify-between text-[13.5px]">
                <label htmlFor="slider-speed" className="text-[#5c5852]">
                  How fast the car stopped
                </label>
                <span className="tabular font-mono font-medium text-[#282828]">
                  {telemetry.speed_drop_kmh.toFixed(0)} km/h drop
                </span>
              </div>
              <input
                id="slider-speed"
                type="range"
                min={0}
                max={180}
                step={1}
                value={telemetry.speed_drop_kmh}
                onChange={(e) =>
                  onUpdateTelemetry({
                    speed_drop_kmh: Number(e.target.value),
                    scenario_id: 'custom',
                  })
                }
                className="gh-slider"
              />
            </div>

            <div>
              <div className="mb-2 flex justify-between text-[13.5px]">
                <label htmlFor="slider-occ" className="text-[#5c5852]">
                  People inside the car
                </label>
                <span className="tabular font-mono font-medium text-[#282828]">
                  {telemetry.occupant_count}{' '}
                  {telemetry.occupant_count === 1 ? 'person' : 'people'}
                </span>
              </div>
              <input
                id="slider-occ"
                type="range"
                min={1}
                max={8}
                step={1}
                value={telemetry.occupant_count}
                onChange={(e) =>
                  onUpdateTelemetry({
                    occupant_count: Number(e.target.value),
                    scenario_id: 'custom',
                  })
                }
                className="gh-slider"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={telemetry.airbag_deployed}
                onClick={() =>
                  onUpdateTelemetry({
                    airbag_deployed: !telemetry.airbag_deployed,
                    scenario_id: 'custom',
                  })
                }
                className={`flex items-center justify-between rounded-[2px] px-4 py-3 text-[13.5px] font-medium ${
                  telemetry.airbag_deployed
                    ? 'bg-[#f7eae7] text-[#3e2022]'
                    : 'bg-[#f4f1ec] text-[#5c5852] hover:text-[#282828]'
                }`}
              >
                <span>Did airbag open?</span>
                <span className="font-mono text-[12px]">
                  {telemetry.airbag_deployed ? 'Yes' : 'No'}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={telemetry.vehicle_rollover}
                onClick={() =>
                  onUpdateTelemetry({
                    vehicle_rollover: !telemetry.vehicle_rollover,
                    scenario_id: 'custom',
                  })
                }
                className={`flex items-center justify-between rounded-[2px] px-4 py-3 text-[13.5px] font-medium ${
                  telemetry.vehicle_rollover
                    ? 'bg-[#f7eae7] text-[#3e2022]'
                    : 'bg-[#f4f1ec] text-[#5c5852] hover:text-[#282828]'
                }`}
              >
                <span>Did car flip over?</span>
                <span className="font-mono text-[12px]">
                  {telemetry.vehicle_rollover ? 'Yes' : 'No'}
                </span>
              </button>
            </div>

            <div>
              <div className="mb-2 text-[13.5px] text-[#5c5852]">
                Is the person awake?
              </div>
              <div className="grid grid-cols-3 gap-2">
                {CONSCIOUSNESS_OPTIONS.map((opt) => {
                  const selected = telemetry.consciousness_status === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onUpdateTelemetry({
                          consciousness_status: opt.value,
                          scenario_id: 'custom',
                        })
                      }
                      className={`rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
                        selected
                          ? 'bg-[#282828] text-[#f4f1ec]'
                          : 'bg-[#f4f1ec] text-[#5c5852] hover:text-[#282828]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="bg-[#f4f1ec] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-[#282828]">
                  <Smartphone className="h-4 w-4 text-[#304f6e]" />
                  <span>Use real phone shake sensor</span>
                </div>
                <button
                  type="button"
                  disabled={!motionSupported}
                  onClick={onToggleMotion}
                  className={`rounded-[2px] px-3.5 py-1.5 text-[12.5px] font-medium ${
                    !motionSupported
                      ? 'cursor-not-allowed bg-[#e3d9c7] text-[#7f7a72]'
                      : motionActive
                        ? 'bg-[#bf3922] text-[#ffffff]'
                        : 'bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632]'
                  }`}
                >
                  {motionActive ? 'Stop listening' : 'Turn on sensor'}
                </button>
              </div>
              <p className="mt-1.5 text-[12.5px] text-[#5c5852]">
                {motionStatus}
              </p>
            </div>
          </div>
        </div>

        <div className="bg-[#ffffff] p-6 sm:p-8 lg:col-span-5">
          <h2 className="text-[19px] font-semibold text-[#282828]">
            What the App Decides
          </h2>
          <p className="mt-1 text-[13px] text-[#7f7a72]">
            {triage.crash_detected
              ? 'We would send help right now using the plan below'
              : 'No crash spotted — no ambulance needed'}
          </p>

          <div className="mt-5 grid grid-cols-2 gap-4 bg-[#f4f1ec] p-5">
            <div>
              <div className="text-[12px] text-[#7f7a72]">Danger level</div>
              <div className="mt-0.5 text-[18px] font-semibold text-[#282828]">
                {plainTriageLabel(triage.triage_level)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[#7f7a72]">Danger score</div>
              <div className="tabular font-mono mt-0.5 text-[18px] font-semibold text-[#282828]">
                {triage.severity_score} / 100
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[#7f7a72]">Ambulance sent</div>
              <div className="mt-0.5 text-[14px] font-semibold text-[#304f6e]">
                {dispatch.selected_ambulance.callsign}
              </div>
              <div className="text-[11.5px] text-[#5c5852]">
                {plainCareTier(dispatch.selected_ambulance.tier)}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[#7f7a72]">Hospital chosen</div>
              <div className="mt-0.5 text-[14px] font-semibold text-[#024442]">
                {dispatch.selected_hospital.name}
              </div>
              <div className="text-[11.5px] text-[#5c5852]">
                {dispatch.selected_hospital.available_trauma_beds} free beds
              </div>
            </div>
          </div>

          <div className="mt-6">
            <h3 className="text-[13px] font-medium text-[#7f7a72]">
              Why the score is {triage.severity_score}
            </h3>
            {triage.score_breakdown.length === 0 ? (
              <p className="mt-2 text-[13px] text-[#7f7a72]">
                Everything looks normal and safe
              </p>
            ) : (
              <ul className="mt-2.5 space-y-2 text-[13.5px]">
                {triage.score_breakdown.map((item) => (
                  <li
                    key={item.factor}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="text-[#5c5852]">{item.factor}</span>
                    <span className="tabular font-mono font-medium text-[#282828]">
                      +{item.points}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="mt-6 text-[13px] leading-relaxed text-[#5c5852]">
            {triage.crash_detected && dispatch.bypassed_hospitals[0]
              ? `We skip ${dispatch.bypassed_hospitals[0].facility.name} because it has 0 free beds, and save ${dispatch.eta.minutes_saved.toFixed(1)} minutes.`
              : `Total trip time is ${dispatch.eta.total_golden_hour_arrival_min.toFixed(1)} minutes.`}
          </p>
        </div>
      </section>
    </div>
  )
}
