import { INITIAL_AMBULANCES } from '../data/simulation'
import type {
  AmbulanceUnit,
  CoordinatePoint,
  HospitalFacility,
} from '../types/goldenhour'

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]
const OSRM_BASE = 'https://router.project-osrm.org'

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

function downsample(points: CoordinatePoint[], maxPts = 52): CoordinatePoint[] {
  if (points.length <= maxPts) return points
  const step = (points.length - 1) / (maxPts - 1)
  const out: CoordinatePoint[] = []
  for (let i = 0; i < maxPts - 1; i++) {
    out.push(points[Math.round(i * step)])
  }
  out.push(points[points.length - 1])
  return out
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const r = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function buildFallbackHospitalsAround(
  lat: number,
  lng: number,
): HospitalFacility[] {
  return [
    {
      id: 'hosp_st_jude',
      name: 'St. Jude Trauma Center',
      trauma_level: 2,
      trauma_label: 'Level II',
      lat: Number((lat - 0.0052).toFixed(6)),
      lng: Number((lng + 0.0145).toFixed(6)),
      total_trauma_beds: 14,
      available_trauma_beds: 0,
      neuro_ready: false,
      ortho_ready: true,
      current_load_pct: 100,
    },
    {
      id: 'hosp_metro_general',
      name: 'Metro General Trauma',
      trauma_level: 1,
      trauma_label: 'Level I',
      lat: Number((lat + 0.024).toFixed(6)),
      lng: Number((lng - 0.0095).toFixed(6)),
      total_trauma_beds: 20,
      available_trauma_beds: 4,
      neuro_ready: true,
      ortho_ready: true,
      current_load_pct: 80,
    },
    {
      id: 'hosp_mercy_neuro',
      name: 'Mercy Neuro & Ortho',
      trauma_level: 2,
      trauma_label: 'Level II',
      lat: Number((lat - 0.0205).toFixed(6)),
      lng: Number((lng - 0.0105).toFixed(6)),
      total_trauma_beds: 12,
      available_trauma_beds: 3,
      neuro_ready: true,
      ortho_ready: true,
      current_load_pct: 75,
    },
    {
      id: 'hosp_harborview',
      name: 'Harborview Community',
      trauma_level: 3,
      trauma_label: 'Level III',
      lat: Number((lat - 0.0255).toFixed(6)),
      lng: Number((lng + 0.0325).toFixed(6)),
      total_trauma_beds: 10,
      available_trauma_beds: 6,
      neuro_ready: false,
      ortho_ready: true,
      current_load_pct: 40,
    },
  ]
}

export function generateFleetAround(lat: number, lng: number): AmbulanceUnit[] {
  const offsets: [number, number][] = [
    [0.0145, -0.0105],
    [-0.008, -0.02],
    [0.022, 0.033],
    [-0.0195, 0.0075],
    [-0.031, 0.018],
  ]
  return INITIAL_AMBULANCES.map((base, i) => ({
    ...base,
    lat: Number((lat + offsets[i][0]).toFixed(6)),
    lng: Number((lng + offsets[i][1]).toFixed(6)),
  }))
}

function inferHospitalProfile(name: string): {
  level: number
  label: string
  totalBeds: number
} {
  const low = name.toLowerCase()
  if (
    low.includes('trauma') ||
    low.includes('general') ||
    low.includes('university') ||
    low.includes('medical center') ||
    low.includes('specialty')
  ) {
    return { level: 1, label: 'Level I', totalBeds: 18 }
  }
  if (low.includes('memorial') || low.includes('regional') || low.includes('hospital')) {
    return { level: 2, label: 'Level II', totalBeds: 12 }
  }
  return { level: 3, label: 'Level III', totalBeds: 8 }
}

export async function fetchOverpassHospitals(
  lat: number,
  lng: number,
  radiusMeters = 12000,
): Promise<{
  hospitals: HospitalFacility[]
  source: 'openstreetmap' | 'fallback'
}> {
  const query = `[out:json][timeout:7];(node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});way["amenity"="hospital"](around:${radiusMeters},${lat},${lng}););out center 20;`

  for (const endpoint of OVERPASS_URLS) {
    try {
      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
        },
        6500,
      )
      if (!resp.ok) continue
      const data = (await resp.json()) as {
        elements?: Array<{
          id?: number
          lat?: number
          lon?: number
          center?: { lat: number; lon: number }
          tags?: { name?: string }
        }>
      }
      const elements = data.elements ?? []
      const seen = new Set<string>()
      const rawList: Array<{
        id: number
        name: string
        lat: number
        lng: number
        distKm: number
      }> = []

      for (const el of elements) {
        const name = el.tags?.name?.trim()
        if (!name || seen.has(name.toLowerCase())) continue
        const hLat = el.lat ?? el.center?.lat
        const hLng = el.lon ?? el.center?.lon
        if (hLat === undefined || hLng === undefined) continue
        seen.add(name.toLowerCase())
        rawList.push({
          id: el.id ?? rawList.length,
          name: name.slice(0, 42),
          lat: Number(hLat.toFixed(6)),
          lng: Number(hLng.toFixed(6)),
          distKm: haversineKm(lat, lng, hLat, hLng),
        })
      }

      rawList.sort((a, b) => a.distKm - b.distKm)
      const picked = rawList.slice(0, 5)
      if (picked.length >= 2) {
        const hospitals: HospitalFacility[] = picked.map((item, idx) => {
          const prof = inferHospitalProfile(item.name)
          // Seed closest facility at 0 beds so zero-bed bypass is visibly testable (editable live in /hospital)
          const avail =
            idx === 0 && picked.length >= 3
              ? 0
              : Math.max(2, prof.totalBeds - 5 - ((idx * 2) % 5))
          return {
            id: `osm_${item.id}`,
            name: item.name,
            trauma_level: prof.level,
            trauma_label: prof.label,
            lat: item.lat,
            lng: item.lng,
            total_trauma_beds: prof.totalBeds,
            available_trauma_beds: avail,
            neuro_ready: prof.level <= 2,
            ortho_ready: true,
            current_load_pct: Math.round(
              ((prof.totalBeds - avail) / prof.totalBeds) * 100,
            ),
          }
        })
        return { hospitals, source: 'openstreetmap' }
      }
    } catch {
      continue
    }
  }

  return {
    hospitals: buildFallbackHospitalsAround(lat, lng),
    source: 'fallback',
  }
}

export async function fetchOsrmRoute(
  start: CoordinatePoint,
  end: CoordinatePoint,
): Promise<{
  route: CoordinatePoint[]
  distanceKm: number
  durationMin: number
  source: 'osrm' | 'haversine'
}> {
  const url = `${OSRM_BASE}/route/v1/driving/${start.lng},${start.lat};${end.lng},${end.lat}?overview=full&geometries=geojson`
  try {
    const resp = await fetchWithTimeout(url, {}, 5000)
    if (!resp.ok) throw new Error('OSRM error')
    const data = (await resp.json()) as {
      routes?: Array<{
        distance?: number
        duration?: number
        geometry?: { coordinates?: Array<[number, number]> }
      }>
    }
    const best = data.routes?.[0]
    const coords = best?.geometry?.coordinates ?? []
    if (coords.length >= 2) {
      const pts = coords.map(([lng, lat]) => ({
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
      }))
      return {
        route: downsample(pts),
        distanceKm: Number(((best?.distance ?? 0) / 1000).toFixed(2)),
        durationMin: Number(
          Math.max(1.2, (best?.duration ?? 0) / 60).toFixed(1),
        ),
        source: 'osrm',
      }
    }
  } catch {
    // Fallback below
  }

  const distKm = Number((haversineKm(start.lat, start.lng, end.lat, end.lng) * 1.28).toFixed(2))
  const dLat = end.lat - start.lat
  const dLng = end.lng - start.lng
  return {
    route: [
      start,
      {
        lat: Number((start.lat + dLat * 0.25).toFixed(6)),
        lng: Number((start.lng + dLng * 0.08).toFixed(6)),
      },
      {
        lat: Number((start.lat + dLat * 0.55).toFixed(6)),
        lng: Number((start.lng + dLng * 0.52).toFixed(6)),
      },
      {
        lat: Number((start.lat + dLat * 0.78).toFixed(6)),
        lng: Number((start.lng + dLng * 0.88).toFixed(6)),
      },
      end,
    ],
    distanceKm: distKm,
    durationMin: Number(Math.max(1.8, (distKm / 46) * 60 + 0.6).toFixed(1)),
    source: 'haversine',
  }
}
