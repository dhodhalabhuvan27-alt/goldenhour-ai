import { Check, Volume2, VolumeX, Square } from 'lucide-react'
import type { EvaluateResponse } from '../types/goldenhour'
import {
  plainDontText,
  plainPriorityLabel,
  plainStepText,
  plainTriageLabel,
} from '../utils/plainLanguage'

interface BystanderCopilotProps {
  evaluation: EvaluateResponse
  checkedStepIds: Set<string>
  onToggleStep: (stepId: string) => void
  speechSupported: boolean
  muted: boolean
  speakingId: string | null
  onToggleMute: () => void
  onSpeak: (text: string, id?: string) => void
  onStopSpeech: () => void
}

const PRIORITY_COLORS = {
  immediate: '#bf3922',
  urgent: '#da6e00',
  monitor: '#304f6e',
} as const

export function BystanderCopilot({
  evaluation,
  checkedStepIds,
  onToggleStep,
  speechSupported,
  muted,
  speakingId,
  onToggleMute,
  onSpeak,
  onStopSpeech,
}: BystanderCopilotProps) {
  const { first_aid: guide, triage, dispatch } = evaluation
  const completedCount = guide.steps.filter((s) =>
    checkedStepIds.has(s.id),
  ).length
  const nextUnchecked = guide.steps.find((s) => !checkedStepIds.has(s.id))

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-5 py-10 lg:px-8">
      <section className="bg-[#ffffff] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl">
            <h1 className="text-[24px] font-semibold leading-snug text-[#282828] sm:text-[28px]">
              {guide.spinal_warning_active
                ? 'Stay calm — do NOT move the person'
                : triage.crash_detected
                  ? 'Stay calm — easy steps while help comes'
                  : 'No crash right now — safety tips'}
            </h1>
            <p className="mt-2 text-[14px] text-[#5c5852]">
              {dispatch.selected_ambulance.callsign} arrives in{' '}
              <span className="tabular font-mono font-medium text-[#282828]">
                {dispatch.eta.ambulance_to_scene_min.toFixed(1)} min
              </span>{' '}
              · {plainTriageLabel(triage.triage_level)}. Tap the button below to
              hear every step out loud.
            </p>
          </div>

          <div className="text-right">
            <div className="tabular font-mono text-[22px] font-semibold text-[#282828]">
              {completedCount} / {guide.steps.length}
            </div>
            <div className="text-[12px] text-[#7f7a72]">Done so far</div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {speechSupported ? (
            <>
              <button
                type="button"
                disabled={muted}
                onClick={() => onSpeak(guide.full_voice_script, 'all')}
                className={`inline-flex items-center gap-2 rounded-[2px] px-4 py-2.5 text-[13.5px] font-medium ${
                  muted
                    ? 'cursor-not-allowed bg-[#e3d9c7] text-[#7f7a72]'
                    : 'bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632]'
                }`}
              >
                <Volume2 className="h-4 w-4" />
                <span>
                  {speakingId === 'all' ? 'Speaking now' : 'Speak all steps'}
                </span>
              </button>

              {nextUnchecked && (
                <button
                  type="button"
                  disabled={muted}
                  onClick={() =>
                    onSpeak(nextUnchecked.voice_text, nextUnchecked.id)
                  }
                  className={`inline-flex items-center gap-2 rounded-[2px] bg-[#f4f1ec] px-4 py-2.5 text-[13.5px] font-medium ${
                    muted
                      ? 'cursor-not-allowed text-[#a1a1a0]'
                      : 'text-[#282828] hover:bg-[#e3d9c7]'
                  }`}
                >
                  <span>Speak next step</span>
                </button>
              )}

              {speakingId && (
                <button
                  type="button"
                  onClick={onStopSpeech}
                  className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3 py-2.5 text-[13px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={muted}
                className="ml-auto inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3.5 py-2.5 text-[13px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
              >
                {muted ? (
                  <>
                    <VolumeX className="h-4 w-4 text-[#da6e00]" />
                    <span>Sound off</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-4 w-4 text-[#024442]" />
                    <span>Sound on</span>
                  </>
                )}
              </button>
            </>
          ) : (
            <p className="text-[13px] text-[#7f7a72]">
              Your browser cannot read aloud right now; please follow the simple
              steps below
            </p>
          )}
        </div>
      </section>

      <section
        className="border-l-[4px] border-[#bf3922] bg-[#f7eae7] p-6"
        role="alert"
      >
        <h2 className="text-[18px] font-semibold text-[#3e2022]">
          Do NOT Do This
        </h2>
        <p className="mt-1 text-[13.5px] text-[#733834]">
          {guide.spinal_warning_active
            ? 'Wait for the ambulance — moving a hurt back or neck can cause lasting harm'
            : 'Simple safety rules to keep everyone safe'}
        </p>
        <ul className="mt-4 space-y-2.5 text-[14.5px] text-[#282828]">
          {guide.critical_donts.map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <span
                className="mt-[9px] inline-block h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[#bf3922]"
                aria-hidden="true"
              />
              <span>{plainDontText(item)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <div className="px-0.5">
          <h2 className="text-[18px] font-semibold text-[#282828]">
            Easy Steps to Follow
          </h2>
          <p className="mt-0.5 text-[13.5px] text-[#7f7a72]">
            Tap each square box when you finish that step
          </p>
        </div>

        <div className="space-y-2.5">
          {guide.steps.map((step) => {
            const checked = checkedStepIds.has(step.id)
            const isSpeaking = speakingId === step.id
            const pColor = PRIORITY_COLORS[step.priority]
            const simple = plainStepText(step.id, step.title, step.instruction)

            return (
              <div
                key={step.id}
                className={`flex items-start gap-4 p-5 transition-colors sm:p-6 ${
                  checked ? 'bg-[#eae5dc]' : 'bg-[#ffffff]'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  aria-label={`Mark ${simple.title} done`}
                  onClick={() => onToggleStep(step.id)}
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#282828] ${
                    checked
                      ? 'bg-[#024442] text-[#f4f1ec]'
                      : 'border border-[#a1a1a0] bg-[#ffffff] hover:border-[#282828]'
                  }`}
                >
                  {checked && <Check className="h-4 w-4 stroke-[3]" />}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleStep(step.id)}
                      className={`text-left text-[16px] font-semibold ${
                        checked
                          ? 'text-[#7f7a72] line-through'
                          : 'text-[#282828]'
                      }`}
                    >
                      {simple.title}
                    </button>
                    <span
                      className="text-[12.5px] font-medium"
                      style={{ color: checked ? '#7f7a72' : pColor }}
                    >
                      {plainPriorityLabel(step.priority)}
                    </span>
                  </div>

                  <p
                    className={`mt-1.5 text-[14.5px] leading-relaxed ${
                      checked ? 'text-[#7f7a72]' : 'text-[#5c5852]'
                    }`}
                  >
                    {simple.body}
                  </p>

                  {speechSupported && !muted && (
                    <div className="mt-3">
                      <button
                        type="button"
                        onClick={() => onSpeak(step.voice_text, step.id)}
                        className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#5c5852] hover:text-[#282828]"
                      >
                        <Volume2 className="h-4 w-4" />
                        <span>{isSpeaking ? 'Speaking' : 'Hear this step'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
