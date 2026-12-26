import type { TelemetrySample } from '../types/goldenhour'
import { plainImpactWord } from '../utils/plainLanguage'

interface TelemetryChartProps {
  samples: TelemetrySample[]
  currentGForce: number
  currentSpeedDrop: number
  crashDetected: boolean
}

export function TelemetryChart({
  samples,
  currentGForce,
  currentSpeedDrop,
  crashDetected,
}: TelemetryChartProps) {
  const width = 760
  const height = 168
  const padLeft = 38
  const padRight = 12
  const padTop = 14
  const padBottom = 22
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const maxG = Math.max(40, ...samples.map((s) => s.gForce))
  const maxD = Math.max(120, ...samples.map((s) => s.speedDrop))
  const stepX = samples.length > 1 ? plotW / (samples.length - 1) : plotW

  const gPoints = samples
    .map((s, idx) => {
      const x = padLeft + idx * stepX
      const y = padTop + plotH - (Math.min(s.gForce, maxG) / maxG) * plotH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  const dPoints = samples
    .map((s, idx) => {
      const x = padLeft + idx * stepX
      const y = padTop + plotH - (Math.min(s.speedDrop, maxD) / maxD) * plotH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')

  const gridLevels = [0, 0.5, 1]
  const peakG = Math.max(...samples.map((s) => s.gForce))
  const thresholdY = padTop + plotH - (Math.min(12, maxG) / maxG) * plotH

  return (
    <section className="bg-[#ffffff] p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h2 className="text-[17px] font-semibold text-[#282828]">
            Car Hit Strength Sensor
          </h2>
          <p className="mt-0.5 text-[13px] text-[#7f7a72]">
            {crashDetected
              ? 'Big jump in the line means a strong crash happened'
              : 'Flat steady line means smooth and safe driving'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 text-[13px]">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2 w-2 rounded-[1px]"
              style={{ backgroundColor: crashDetected ? '#bf3922' : '#304f6e' }}
            />
            <span className="text-[#5c5852]">Hit force</span>
            <span className="tabular font-mono font-medium text-[#282828]">
              {currentGForce.toFixed(1)} G
            </span>
            <span className="hidden text-[#7f7a72] sm:inline">
              ({plainImpactWord(currentGForce)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-[#da6e00]" />
            <span className="text-[#5c5852]">Sudden stop</span>
            <span className="tabular font-mono font-medium text-[#282828]">
              {currentSpeedDrop.toFixed(0)} km/h
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#7f7a72]">Strongest</span>
            <span className="tabular font-mono font-medium text-[#282828]">
              {peakG.toFixed(1)} G
            </span>
          </div>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[168px] w-full"
        role="img"
        aria-label="Chart showing how hard the car hit and how suddenly it stopped"
      >
        {gridLevels.map((lvl) => {
          const y = padTop + plotH - lvl * plotH
          const label = Math.round(lvl * maxG)
          return (
            <g key={lvl}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e8e1d5"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="#7f7a72"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                {label}G
              </text>
            </g>
          )
        })}

        <line
          x1={padLeft}
          y1={thresholdY}
          x2={width - padRight}
          y2={thresholdY}
          stroke="#d8a0a6"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
        <text
          x={width - padRight}
          y={thresholdY - 5}
          textAnchor="end"
          fill="#bf3922"
          fontSize="10.5"
          fontFamily="DM Sans, sans-serif"
        >
          Above this line means crash alert
        </text>

        <polyline
          fill="none"
          stroke="#da6e00"
          strokeWidth="1.75"
          strokeLinejoin="miter"
          points={dPoints}
        />
        <polyline
          fill="none"
          stroke={crashDetected ? '#bf3922' : '#304f6e'}
          strokeWidth="2.4"
          strokeLinejoin="miter"
          points={gPoints}
        />

        <text
          x={padLeft}
          y={height - 4}
          fill="#7f7a72"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          18s ago
        </text>
        <text
          x={width - padRight}
          y={height - 4}
          textAnchor="end"
          fill="#7f7a72"
          fontSize="10"
          fontFamily="IBM Plex Mono, monospace"
        >
          Right now
        </text>
      </svg>
    </section>
  )
}
