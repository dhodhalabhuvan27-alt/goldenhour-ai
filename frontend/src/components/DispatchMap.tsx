import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { MAP_CENTER } from '../data/simulation'
import type {
  AmbulanceUnit,
  CoordinatePoint,
  DispatchResult,
  HospitalFacility,
} from '../types/goldenhour'

interface DispatchMapProps {
  ambulances: AmbulanceUnit[]
  hospitals: HospitalFacility[]
  crashLocation: CoordinatePoint
  locationLabel: string
  dispatch: DispatchResult
  crashDetected: boolean
  ambulanceProgress: number
  mode: 'leaflet' | 'schematic'
}

function interpolatePolyline(
  points: CoordinatePoint[],
  t: number,
): CoordinatePoint {
  if (points.length === 0) return MAP_CENTER
  if (points.length === 1 || t <= 0) return points[0]
  if (t >= 1) return points[points.length - 1]
  const totalSegs = points.length - 1
  const scaled = t * totalSegs
  const segIdx = Math.min(totalSegs - 1, Math.floor(scaled))
  const localT = scaled - segIdx
  const a = points[segIdx]
  const b = points[segIdx + 1]
  return {
    lat: a.lat + (b.lat - a.lat) * localT,
    lng: a.lng + (b.lng - a.lng) * localT,
  }
}

export function DispatchMap({
  ambulances,
  hospitals,
  crashLocation,
  locationLabel,
  dispatch,
  crashDetected,
  ambulanceProgress,
  mode,
}: DispatchMapProps) {
  const [tileTier, setTileTier] = useState<'street' | 'topo' | 'schematic'>(
    'street',
  )
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const tileLayerRef = useRef<L.TileLayer | null>(null)
  const layerGroupRef = useRef<L.LayerGroup | null>(null)
  const ambMarkerRef = useRef<L.Marker | null>(null)
  const tileErrorsRef = useRef(0)
  const lastFitSigRef = useRef('')

  const movingCoord = useMemo(() => {
    if (!crashDetected) {
      return {
        lat: dispatch.selected_ambulance.lat,
        lng: dispatch.selected_ambulance.lng,
      }
    }
    if (ambulanceProgress <= 1) {
      return interpolatePolyline(dispatch.dispatch_route, ambulanceProgress)
    }
    return interpolatePolyline(
      dispatch.hospital_route,
      Math.min(1, ambulanceProgress - 1),
    )
  }, [
    crashDetected,
    ambulanceProgress,
    dispatch.dispatch_route,
    dispatch.hospital_route,
    dispatch.selected_ambulance.lat,
    dispatch.selected_ambulance.lng,
  ])

  const effectiveMode = tileTier === 'schematic' ? 'schematic' : mode

  useEffect(() => {
    if (effectiveMode !== 'leaflet' || !containerRef.current) return
    if (mapRef.current) return

    const map = L.map(containerRef.current, {
      center: [crashLocation.lat, crashLocation.lng],
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: false,
    })

    layerGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    lastFitSigRef.current = ''

    const ro = new ResizeObserver(() => {
      map.invalidateSize()
    })
    ro.observe(containerRef.current)
    window.setTimeout(() => map.invalidateSize(), 60)

    return () => {
      ro.disconnect()
      map.remove()
      mapRef.current = null
      tileLayerRef.current = null
      layerGroupRef.current = null
      ambMarkerRef.current = null
    }
  }, [effectiveMode])

  useEffect(() => {
    if (effectiveMode !== 'leaflet' || !mapRef.current) return
    if (tileLayerRef.current) {
      mapRef.current.removeLayer(tileLayerRef.current)
      tileLayerRef.current = null
    }
    tileErrorsRef.current = 0

    const url =
      tileTier === 'topo'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'
        : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
    const attribution = 'Tiles &copy; Esri &mdash; Source: Esri, HERE, Garmin, OpenStreetMap contributors'

    const layer = L.tileLayer(url, {
      attribution,
      maxZoom: 19,
      crossOrigin: true,
    })

    layer.on('tileerror', () => {
      tileErrorsRef.current += 1
      if (tileErrorsRef.current >= 5) {
        setTileTier((prev) => (prev === 'street' ? 'topo' : 'schematic'))
      }
    })
    layer.addTo(mapRef.current)
    tileLayerRef.current = layer
  }, [effectiveMode, tileTier])

  useEffect(() => {
    if (effectiveMode !== 'leaflet' || !mapRef.current || !layerGroupRef.current)
      return
    const group = layerGroupRef.current
    group.clearLayers()
    ambMarkerRef.current = null

    const bypassedIds = new Set(
      dispatch.bypassed_hospitals.map((b) => b.facility.id),
    )

    if (crashDetected && dispatch.bypass_route) {
      const pts = dispatch.bypass_route.map(
        (p) => [p.lat, p.lng] as [number, number],
      )
      L.polyline(pts, {
        color: '#ffffff',
        weight: 5,
        opacity: 0.78,
        dashArray: '6 8',
      }).addTo(group)
      L.polyline(pts, {
        color: '#bf3922',
        weight: 3,
        dashArray: '6 8',
        opacity: 0.95,
      }).addTo(group)
    }

    if (crashDetected) {
      const hospPts = dispatch.hospital_route.map(
        (p) => [p.lat, p.lng] as [number, number],
      )
      L.polyline(hospPts, { color: '#ffffff', weight: 7, opacity: 0.88 }).addTo(
        group,
      )
      L.polyline(hospPts, { color: '#024442', weight: 4.5, opacity: 1 }).addTo(
        group,
      )

      const dispPts = dispatch.dispatch_route.map(
        (p) => [p.lat, p.lng] as [number, number],
      )
      L.polyline(dispPts, { color: '#ffffff', weight: 7, opacity: 0.88 }).addTo(
        group,
      )
      L.polyline(dispPts, { color: '#304f6e', weight: 4.5, opacity: 1 }).addTo(
        group,
      )
    }

    hospitals.forEach((h) => {
      const isSelected = crashDetected && h.id === dispatch.selected_hospital.id
      const isFull = h.available_trauma_beds === 0 || bypassedIds.has(h.id)
      const accent = isFull ? '#bf3922' : isSelected ? '#024442' : '#3d5a4b'
      const bg = isSelected ? '#e6efec' : isFull ? '#f7eae7' : '#ffffff'
      const bedText = isFull
        ? '0 beds — Full'
        : `${h.available_trauma_beds}/${h.total_trauma_beds} free`
      const shortName = h.name
        .replace(' Trauma Center', '')
        .replace(' Community', '')

      const icon = L.divIcon({
        className: 'gh-map-marker',
        iconSize: [162, 38],
        iconAnchor: [81, 19],
        html: `<div style="background:${bg};border-left:4px solid ${accent};box-shadow:0 1px 4px rgba(0,0,0,0.22);color:#282828;padding:4px 8px;border-radius:2px;font-size:11.5px;line-height:1.25;white-space:nowrap;font-family:DM Sans,sans-serif;">
          <div style="font-weight:700;">H ${shortName}</div>
          <div style="color:${accent};font-family:IBM Plex Mono,monospace;font-size:10.5px;font-weight:500;">${h.trauma_label} · ${bedText}</div>
        </div>`,
      })

      L.marker([h.lat, h.lng], { icon })
        .bindTooltip(`${h.name} (${h.trauma_label}) — ${bedText}`, {
          className: 'gh-tooltip',
          direction: 'top',
        })
        .addTo(group)
    })

    ambulances.forEach((a) => {
      if (crashDetected && a.id === dispatch.selected_ambulance.id) return
      const isBackup = crashDetected && dispatch.backup_ambulance?.id === a.id
      const icon = L.divIcon({
        className: 'gh-map-marker',
        iconSize: [92, 24],
        iconAnchor: [46, 12],
        html: `<div style="background:#ffffff;border-left:3px solid ${isBackup ? '#da6e00' : '#304f6e'};box-shadow:0 1px 3px rgba(0,0,0,0.2);color:#282828;padding:2px 7px;border-radius:2px;font-size:10.5px;font-weight:600;white-space:nowrap;font-family:IBM Plex Mono,monospace;">${a.callsign} ${a.tier}</div>`,
      })
      L.marker([a.lat, a.lng], { icon }).addTo(group)
    })

    if (crashDetected) {
      const crashIcon = L.divIcon({
        className: 'gh-map-marker',
        iconSize: [122, 28],
        iconAnchor: [10, 14],
        html: `<div style="display:flex;align-items:center;gap:6px;white-space:nowrap;">
          <span style="display:inline-block;width:14px;height:14px;background:#bf3922;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.3);border-radius:1px;"></span>
          <span style="background:#282828;color:#ffffff;padding:3px 8px;border-radius:2px;font-size:11.5px;font-weight:600;font-family:DM Sans,sans-serif;">Crash site</span>
        </div>`,
      })
      L.marker([crashLocation.lat, crashLocation.lng], {
        icon: crashIcon,
        zIndexOffset: 750,
      })
        .bindTooltip(locationLabel, {
          className: 'gh-tooltip',
          direction: 'top',
        })
        .addTo(group)

      const ambIcon = L.divIcon({
        className: 'gh-map-marker',
        iconSize: [112, 26],
        iconAnchor: [56, 13],
        html: `<div style="background:#304f6e;border:2px solid #ffffff;box-shadow:0 1px 5px rgba(0,0,0,0.28);color:#ffffff;padding:2px 8px;border-radius:2px;font-size:11px;font-weight:600;white-space:nowrap;font-family:IBM Plex Mono,monospace;">${dispatch.selected_ambulance.callsign} ${dispatch.selected_ambulance.tier}</div>`,
      })
      ambMarkerRef.current = L.marker([movingCoord.lat, movingCoord.lng], {
        icon: ambIcon,
        zIndexOffset: 900,
      }).addTo(group)
    }

    // Only refit when the hospital set changes (e.g. Use My Location) or crash lands outside view
    const hospitalSig = JSON.stringify(
      hospitals.map((h) => [h.id, h.lat.toFixed(3), h.lng.toFixed(3)]),
    )
    if (hospitalSig !== lastFitSigRef.current) {
      lastFitSigRef.current = hospitalSig
      const boundsPts: [number, number][] = [
        ...hospitals.map((h) => [h.lat, h.lng] as [number, number]),
        ...ambulances.map((a) => [a.lat, a.lng] as [number, number]),
      ]
      if (boundsPts.length > 0) {
        mapRef.current.fitBounds(L.latLngBounds(boundsPts), {
          padding: [64, 72],
          maxZoom: 13,
          animate: false,
        })
      }
    } else if (
      crashDetected &&
      !mapRef.current.getBounds().pad(-0.1).contains([crashLocation.lat, crashLocation.lng])
    ) {
      mapRef.current.panTo([crashLocation.lat, crashLocation.lng], { animate: true })
    }
  }, [
    effectiveMode,
    ambulances,
    hospitals,
    crashLocation,
    locationLabel,
    dispatch,
    crashDetected,
  ])

  useEffect(() => {
    if (effectiveMode !== 'leaflet' || !ambMarkerRef.current) return
    ambMarkerRef.current.setLatLng([movingCoord.lat, movingCoord.lng])
  }, [effectiveMode, movingCoord])

  const bounds = useMemo(() => {
    const pts: CoordinatePoint[] = [
      ...hospitals.map((h) => ({ lat: h.lat, lng: h.lng })),
      ...ambulances.map((a) => ({ lat: a.lat, lng: a.lng })),
      crashLocation,
    ]
    const lats = pts.map((p) => p.lat)
    const lngs = pts.map((p) => p.lng)
    const minLat = Math.min(...lats)
    const maxLat = Math.max(...lats)
    const minLng = Math.min(...lngs)
    const maxLng = Math.max(...lngs)
    const padLat = Math.max(0.008, (maxLat - minLat) * 0.18)
    const padLng = Math.max(0.01, (maxLng - minLng) * 0.18)
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    }
  }, [hospitals, ambulances, crashLocation])

  const project = (p: CoordinatePoint) => {
    const x =
      ((p.lng - bounds.minLng) /
        Math.max(0.0001, bounds.maxLng - bounds.minLng)) *
        960 +
      40
    const y =
      ((bounds.maxLat - p.lat) /
        Math.max(0.0001, bounds.maxLat - bounds.minLat)) *
        470 +
      35
    return { x, y }
  }

  const toPath = (pts: CoordinatePoint[]) =>
    pts
      .map((p, idx) => {
        const pt = project(p)
        return `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`
      })
      .join(' ')

  const crashPt = project(crashLocation)
  const movingPt = project(movingCoord)

  return (
    <div className="relative isolate z-0 h-[500px] w-full overflow-hidden bg-[#ebe6dc] sm:h-[560px] lg:h-[620px]">
      {effectiveMode === 'leaflet' ? (
        <div ref={containerRef} className="h-full w-full" />
      ) : (
        <svg
          viewBox="0 0 1040 540"
          className="h-full w-full"
          role="img"
          aria-label="Road-network map showing ambulances, crash site, and hospitals"
        >
          <rect width="1040" height="540" fill="#ebe6dc" />
          <g stroke="#d5cdbe" strokeWidth="2">
            <line x1="0" y1="108" x2="1040" y2="108" />
            <line x1="0" y1="228" x2="1040" y2="228" />
            <line x1="0" y1="348" x2="1040" y2="348" />
            <line x1="0" y1="448" x2="1040" y2="448" />
            <line x1="168" y1="0" x2="168" y2="540" />
            <line x1="388" y1="0" x2="388" y2="540" />
            <line x1="608" y1="0" x2="608" y2="540" />
            <line x1="828" y1="0" x2="828" y2="540" />
          </g>

          {crashDetected && dispatch.bypass_route && (
            <path
              d={toPath(dispatch.bypass_route)}
              fill="none"
              stroke="#bf3922"
              strokeWidth="3"
              strokeDasharray="7 7"
            />
          )}

          {crashDetected && (
            <>
              <path
                d={toPath(dispatch.hospital_route)}
                fill="none"
                stroke="#024442"
                strokeWidth="4.5"
              />
              <path
                d={toPath(dispatch.dispatch_route)}
                fill="none"
                stroke="#304f6e"
                strokeWidth="4.5"
              />
            </>
          )}

          {hospitals.map((h) => {
            const pt = project(h)
            const isSelected =
              crashDetected && h.id === dispatch.selected_hospital.id
            const isFull = h.available_trauma_beds === 0
            const accent = isFull
              ? '#bf3922'
              : isSelected
                ? '#024442'
                : '#3d5a4b'
            const bg = isSelected
              ? '#e6efec'
              : isFull
                ? '#f7eae7'
                : '#ffffff'
            const labelX = pt.x > 760 ? pt.x - 168 : pt.x + 10
            const shortName = h.name
              .replace(' Trauma Center', '')
              .replace(' Community', '')
            return (
              <g key={h.id}>
                <rect
                  x={pt.x - 5}
                  y={pt.y - 5}
                  width="10"
                  height="10"
                  fill={accent}
                />
                <rect
                  x={labelX}
                  y={pt.y - 19}
                  width="156"
                  height="38"
                  fill={bg}
                  rx="2"
                />
                <rect
                  x={labelX}
                  y={pt.y - 19}
                  width="4"
                  height="38"
                  fill={accent}
                />
                <text
                  x={labelX + 11}
                  y={pt.y - 3}
                  fill="#282828"
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="DM Sans, sans-serif"
                >
                  {shortName}
                </text>
                <text
                  x={labelX + 11}
                  y={pt.y + 12}
                  fill={accent}
                  fontSize="10.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {h.trauma_label} ·{' '}
                  {isFull
                    ? '0 beds — Full'
                    : `${h.available_trauma_beds}/${h.total_trauma_beds} free`}
                </text>
              </g>
            )
          })}

          {ambulances.map((a) => {
            if (crashDetected && a.id === dispatch.selected_ambulance.id)
              return null
            const pt = project(a)
            return (
              <g key={a.id}>
                <rect
                  x={pt.x - 4}
                  y={pt.y - 4}
                  width="8"
                  height="8"
                  fill="#304f6e"
                />
                <text
                  x={pt.x + 10}
                  y={pt.y + 4}
                  fill="#282828"
                  fontSize="11"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {a.callsign} {a.tier}
                </text>
              </g>
            )
          })}

          {crashDetected && (
            <>
              <g>
                <rect
                  x={crashPt.x - 7}
                  y={crashPt.y - 7}
                  width="14"
                  height="14"
                  fill="#bf3922"
                  stroke="#ffffff"
                  strokeWidth="2.5"
                />
                <rect
                  x={crashPt.x + 12}
                  y={crashPt.y - 12}
                  width="74"
                  height="24"
                  fill="#282828"
                  rx="2"
                />
                <text
                  x={crashPt.x + 20}
                  y={crashPt.y + 4}
                  fill="#f4f1ec"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="DM Sans, sans-serif"
                >
                  Crash site
                </text>
              </g>

              <g>
                <rect
                  x={movingPt.x - 44}
                  y={movingPt.y - 13}
                  width="88"
                  height="26"
                  fill="#304f6e"
                  rx="2"
                />
                <text
                  x={movingPt.x}
                  y={movingPt.y + 4}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="11"
                  fontWeight="600"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {dispatch.selected_ambulance.callsign}
                </text>
              </g>
            </>
          )}
        </svg>
      )}

      <div className="pointer-events-none absolute bottom-4 left-4 z-[400] hidden items-center gap-4 bg-[#ffffff] px-3.5 py-2 text-[12px] text-[#282828] sm:flex">
        <span className="flex items-center gap-2">
          <span className="inline-block h-[3px] w-4 bg-[#304f6e]" />
          Ambulance route
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-[3px] w-4 bg-[#024442]" />
          Open hospital route
        </span>
        <span className="flex items-center gap-2">
          <span className="inline-block h-[2px] w-4 border-t-2 border-dashed border-[#bf3922]" />
          Full hospital skipped
        </span>
      </div>
    </div>
  )
}
