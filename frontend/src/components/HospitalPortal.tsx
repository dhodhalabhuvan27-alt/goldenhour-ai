import { Minus, Plus, RotateCcw } from 'lucide-react'
import type { EvaluateResponse, HospitalFacility } from '../types/goldenhour'

interface HospitalPortalProps {
  hospitals: HospitalFacility[]
  hospitalSource: 'openstreetmap' | 'fallback' | 'synthetic'
  evaluation: EvaluateResponse
  crashActive: boolean
  onAdjustBeds: (hospitalId: string, nextBeds: number) => void
  onResetBeds: () => void
  onOpenCommand: () => void
}

export function HospitalPortal({
  hospitals,
  hospitalSource,
  evaluation,
  crashActive,
  onAdjustBeds,
  onResetBeds,
  onOpenCommand,
}: HospitalPortalProps) {
  const { dispatch } = evaluation
  const activeTargetId = crashActive ? dispatch.selected_hospital.id : null

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-5 py-10 lg:px-8">
      <section className="bg-[#ffffff] p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-semibold text-[#282828]">
              Hospital Bed Desk
            </h1>
            <p className="mt-1.5 max-w-xl text-[14px] text-[#5c5852]">
              Change free trauma beds live below. Dropping the assigned hospital
              to 0 immediately reroutes the ambulance on the Help Map and sends
              an updated alert.
            </p>
            <p className="mt-2 text-[12px] text-[#7f7a72]">
              Source:{' '}
              {hospitalSource === 'openstreetmap'
                ? 'Real nearby hospitals from OpenStreetMap Overpass'
                : 'Built-in corridor hospitals (fallback mode)'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetBeds}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#f4f1ec] px-3.5 py-2 text-[13px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset beds</span>
            </button>
            <button
              type="button"
              onClick={onOpenCommand}
              className="rounded-[2px] bg-[#282828] px-3.5 py-2 text-[13px] font-medium text-[#f4f1ec] hover:bg-[#3a3632]"
            >
              View Help Map
            </button>
          </div>
        </div>
      </section>

      <div className="space-y-4">
        {hospitals.map((h) => {
          const isTarget = activeTargetId === h.id
          const isFull = h.available_trauma_beds === 0
          const specs = [
            h.neuro_ready ? 'Head & spine ready' : 'General care',
            h.ortho_ready ? 'Bone surgery ready' : null,
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <section
              key={h.id}
              className={`border-l-[4px] p-5 sm:p-6 ${
                isFull
                  ? 'border-[#bf3922] bg-[#f7eae7]'
                  : isTarget
                    ? 'border-[#024442] bg-[#e6efec]'
                    : 'border-[#d8d1c5] bg-[#ffffff]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <h2 className="text-[18px] font-semibold text-[#282828]">
                      {h.name}
                    </h2>
                    <span className="text-[12.5px] font-medium text-[#5c5852]">
                      Trauma {h.trauma_label}
                    </span>
                    {isTarget && (
                      <span className="text-[12.5px] font-semibold text-[#024442]">
                        Incoming ambulance ({dispatch.selected_ambulance.callsign})
                      </span>
                    )}
                    {isFull && (
                      <span className="text-[12.5px] font-semibold text-[#bf3922]">
                        Full — skipped by dispatch
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[13px] text-[#5c5852]">{specs}</p>
                  {isTarget && (
                    <p className="mt-1.5 text-[13px] font-medium text-[#024442]">
                      ETA from crash scene:{' '}
                      <span className="tabular font-mono">
                        {dispatch.eta.scene_to_hospital_min.toFixed(1)} min
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label={`Decrease beds at ${h.name}`}
                    disabled={h.available_trauma_beds <= 0}
                    onClick={() =>
                      onAdjustBeds(h.id, Math.max(0, h.available_trauma_beds - 1))
                    }
                    className="flex h-10 w-10 items-center justify-center rounded-[2px] bg-[#282828] text-[#f4f1ec] hover:bg-[#3a3632] disabled:cursor-not-allowed disabled:bg-[#d8d1c5] disabled:text-[#7f7a72]"
                  >
                    <Minus className="h-4 w-4" />
                  </button>

                  <div className="min-w-[82px] text-center">
                    <div
                      className="tabular font-mono text-[28px] font-semibold leading-none"
                      style={{ color: isFull ? '#bf3922' : '#282828' }}
                    >
                      {h.available_trauma_beds}
                    </div>
                    <div className="mt-1 text-[11.5px] text-[#5c5852]">
                      of {h.total_trauma_beds} free
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={`Increase beds at ${h.name}`}
                    disabled={h.available_trauma_beds >= h.total_trauma_beds}
                    onClick={() =>
                      onAdjustBeds(
                        h.id,
                        Math.min(h.total_trauma_beds, h.available_trauma_beds + 1),
                      )
                    }
                    className="flex h-10 w-10 items-center justify-center rounded-[2px] bg-[#024442] text-[#f4f1ec] hover:bg-[#035956] disabled:cursor-not-allowed disabled:bg-[#d8d1c5] disabled:text-[#7f7a72]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>

                  {!isFull && (
                    <button
                      type="button"
                      onClick={() => onAdjustBeds(h.id, 0)}
                      className="ml-1 rounded-[2px] bg-[#bf3922] px-3 py-2 text-[12px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
                    >
                      Set 0
                    </button>
                  )}
                </div>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
