import {
  BASELINE_IMPACT,
  INITIAL_AMBULANCES,
  INITIAL_HOSPITALS,
  MAP_CENTER,
  SCENARIO_PRESETS,
} from '../data/simulation'
import type {
  ConnectionMode,
  EvaluateResponse,
  ReserveBedResponse,
  StateResponse,
  TelemetryInput,
} from '../types/goldenhour'
import { evaluateLocal, reserveBedLocal } from './localEngine'

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? ''

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 2000,
): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

export async function loadInitialState(): Promise<{
  data: StateResponse
  mode: ConnectionMode
}> {
  try {
    const res = await fetchWithTimeout(`${API_BASE}/api/state`, {}, 1800)
    if (!res.ok) throw new Error('Backend unavailable')
    const data = (await res.json()) as StateResponse
    return { data, mode: 'api' }
  } catch {
    return {
      data: {
        ambulances: INITIAL_AMBULANCES,
        hospitals: INITIAL_HOSPITALS,
        presets: SCENARIO_PRESETS,
        baseline_impact: BASELINE_IMPACT,
        map_center: MAP_CENTER,
      },
      mode: 'local',
    }
  }
}

export async function evaluateTelemetry(
  telemetry: TelemetryInput,
  preferLocal: boolean,
): Promise<{ result: EvaluateResponse; mode: ConnectionMode }> {
  if (preferLocal) {
    return { result: evaluateLocal(telemetry), mode: 'local' }
  }
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/evaluate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(telemetry),
      },
      1800,
    )
    if (!res.ok) throw new Error('Evaluate failed')
    const result = (await res.json()) as EvaluateResponse
    return { result, mode: 'api' }
  } catch {
    return { result: evaluateLocal(telemetry), mode: 'local' }
  }
}

export async function reserveTraumaBed(
  hospitalId: string,
  bedsRequested: number,
  preferLocal: boolean,
): Promise<{ result: ReserveBedResponse; mode: ConnectionMode }> {
  if (preferLocal) {
    return { result: reserveBedLocal(hospitalId, bedsRequested), mode: 'local' }
  }
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/api/dispatch/reserve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hospital_id: hospitalId,
          beds_requested: bedsRequested,
        }),
      },
      1800,
    )
    if (!res.ok) throw new Error('Reserve failed')
    const result = (await res.json()) as ReserveBedResponse
    return { result, mode: 'api' }
  } catch {
    return { result: reserveBedLocal(hospitalId, bedsRequested), mode: 'local' }
  }
}
