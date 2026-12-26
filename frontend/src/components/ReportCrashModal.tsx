import { useEffect, useState } from 'react'
import { X, MapPin } from 'lucide-react'
import type { ConsciousnessStatus } from '../types/goldenhour'

interface ReportCrashModalProps {
  open: boolean
  defaultLat: number
  defaultLng: number
  onClose: () => void
  onSubmit: (payload: {
    locationLabel: string
    lat: number
    lng: number
    occupantCount: number
    consciousness: ConsciousnessStatus
    rollover: boolean
    airbagDeployed: boolean
    impactG: number
    speedDrop: number
  }) => void
}

export function ReportCrashModal({
  open,
  defaultLat,
  defaultLng,
  onClose,
  onSubmit,
}: ReportCrashModalProps) {
  const [locationLabel, setLocationLabel] = useState('')
  const [lat, setLat] = useState(defaultLat)
  const [lng, setLng] = useState(defaultLng)
  const [occupantCount, setOccupantCount] = useState(1)
  const [consciousness, setConsciousness] =
    useState<ConsciousnessStatus>('unknown')
  const [rollover, setRollover] = useState(false)
  const [airbagDeployed, setAirbagDeployed] = useState(true)
  const [severityChoice, setSeverityChoice] = useState<
    'moderate' | 'severe' | 'critical'
  >('severe')
  const [gpsText, setGpsText] = useState('Using map coordinates')

  // Always sync modal coordinates with latest GPS/map state when opened
  useEffect(() => {
    if (open) {
      setLat(defaultLat)
      setLng(defaultLng)
      setGpsText(
        `Map center (${defaultLat.toFixed(5)}, ${defaultLng.toFixed(5)})`,
      )
    }
  }, [open, defaultLat, defaultLng])

  if (!open) return null

  const useDeviceGps = () => {
    if (!('geolocation' in navigator)) {
      setGpsText('GPS unavailable on this browser')
      return
    }
    setGpsText('Reading live GPS location...')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)))
        setLng(Number(pos.coords.longitude.toFixed(6)))
        setGpsText(
          `GPS locked (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)})`,
        )
      },
      () => {
        setGpsText('GPS blocked — enter location or keep map coordinates')
      },
      { enableHighAccuracy: true, timeout: 7000 },
    )
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const gMap = { moderate: 16.0, severe: 24.0, critical: 34.0 }
    const dMap = { moderate: 48.0, severe: 74.0, critical: 98.0 }
    onSubmit({
      locationLabel: locationLabel.trim() || 'Reported Road Incident',
      lat,
      lng,
      occupantCount,
      consciousness,
      rollover,
      airbagDeployed,
      impactG: gMap[severityChoice],
      speedDrop: dMap[severityChoice],
    })
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#282828]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Report real emergency crash"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto bg-[#ffffff] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[21px] font-semibold text-[#282828]">
              Report Real Crash
            </h2>
            <p className="mt-1 text-[13px] text-[#5c5852]">
              Dispatches the closest ambulance, checks open trauma beds, and
              builds live Apple & Google Maps routes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report form"
            className="rounded-[2px] bg-[#f4f1ec] p-2 text-[#5c5852] hover:bg-[#e3d9c7]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="rc-loc"
              className="block text-[13px] font-medium text-[#282828]"
            >
              Road or landmark
            </label>
            <input
              id="rc-loc"
              type="text"
              value={locationLabel}
              onChange={(e) => setLocationLabel(e.target.value)}
              placeholder="Example: Highway exit 14 near bridge"
              className="mt-1.5 w-full rounded-[2px] border border-[#d8d1c5] bg-[#f4f1ec] px-3 py-2.5 text-[14px] text-[#282828] focus:border-[#282828] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#f4f1ec] p-3">
            <span className="text-[12.5px] text-[#5c5852]">{gpsText}</span>
            <button
              type="button"
              onClick={useDeviceGps}
              className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#282828] px-3 py-1.5 text-[12px] font-medium text-[#f4f1ec] hover:bg-[#3a3632]"
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Use live GPS</span>
            </button>
          </div>

          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[#282828]">
              How serious does it look?
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'moderate', label: 'Minor / Medium' },
                  { id: 'severe', label: 'Serious' },
                  { id: 'critical', label: 'Life-threatening' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSeverityChoice(opt.id)}
                  className={`rounded-[2px] px-2.5 py-2 text-[12.5px] font-medium ${
                    severityChoice === opt.id
                      ? 'bg-[#bf3922] text-[#ffffff]'
                      : 'bg-[#f4f1ec] text-[#5c5852]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="rc-occ"
                className="block text-[13px] font-medium text-[#282828]"
              >
                People hurt
              </label>
              <input
                id="rc-occ"
                type="number"
                min={1}
                max={8}
                value={occupantCount}
                onChange={(e) =>
                  setOccupantCount(Math.max(1, Math.min(8, Number(e.target.value) || 1)))
                }
                className="mt-1.5 w-full rounded-[2px] border border-[#d8d1c5] bg-[#f4f1ec] px-3 py-2 font-mono text-[14px] text-[#282828]"
              />
            </div>

            <div>
              <label
                htmlFor="rc-awake"
                className="block text-[13px] font-medium text-[#282828]"
              >
                Are they awake?
              </label>
              <select
                id="rc-awake"
                value={consciousness}
                onChange={(e) =>
                  setConsciousness(e.target.value as ConsciousnessStatus)
                }
                className="mt-1.5 w-full rounded-[2px] border border-[#d8d1c5] bg-[#f4f1ec] px-3 py-2 text-[14px] text-[#282828]"
              >
                <option value="responsive">Awake</option>
                <option value="unknown">Not sure</option>
                <option value="unresponsive">Not waking up</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRollover((v) => !v)}
              className={`rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
                rollover
                  ? 'bg-[#f7eae7] text-[#3e2022]'
                  : 'bg-[#f4f1ec] text-[#5c5852]'
              }`}
            >
              Car flipped: {rollover ? 'Yes' : 'No'}
            </button>
            <button
              type="button"
              onClick={() => setAirbagDeployed((v) => !v)}
              className={`rounded-[2px] px-3 py-2.5 text-[13px] font-medium ${
                airbagDeployed
                  ? 'bg-[#f7eae7] text-[#3e2022]'
                  : 'bg-[#f4f1ec] text-[#5c5852]'
              }`}
            >
              Airbag opened: {airbagDeployed ? 'Yes' : 'No'}
            </button>
          </div>

          <button
            type="submit"
            className="mt-2 w-full rounded-[2px] bg-[#bf3922] px-4 py-3.5 text-[14.5px] font-semibold text-[#ffffff] hover:bg-[#a6301c]"
          >
            Dispatch Emergency Help Now
          </button>
        </form>
      </div>
    </div>
  )
}
