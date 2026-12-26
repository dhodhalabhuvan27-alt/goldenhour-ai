import type {
  DispatchResult,
  HospitalFacility,
  TelemetryInput,
  TriageResult,
} from '../types/goldenhour'
import {
  buildAppleMapsFullRouteUrl,
  buildGoogleMapsFullRouteUrl,
} from '../utils/mapLinks'
import type { SyncAlertMeta } from './syncChannel'

export interface IntegrationSettings {
  roomCode: string
}

export interface ServerIntegrationStatus {
  telegramConfigured: boolean
  geminiConfigured: boolean
  backendReachable: boolean
}

const SETTINGS_KEY = 'goldenhour_room_settings_v2'

export function loadIntegrationSettings(defaultRoom = 'demo'): IntegrationSettings {
  if (typeof window === 'undefined') return { roomCode: defaultRoom }
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { roomCode: defaultRoom }
    const parsed = JSON.parse(raw) as Partial<IntegrationSettings>
    return { roomCode: parsed.roomCode?.trim() || defaultRoom }
  } catch {
    return { roomCode: defaultRoom }
  }
}

export function saveIntegrationSettings(settings: IntegrationSettings): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ roomCode: settings.roomCode }),
    )
    // Clean up any legacy secret keys that older builds may have stored
    window.localStorage.removeItem('goldenhour_integrations_v1')
  } catch {
    // Ignore storage errors
  }
}

export async function fetchServerIntegrationStatus(): Promise<ServerIntegrationStatus> {
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 2000)
    const resp = await fetch('/api/integrations/status', {
      signal: controller.signal,
    })
    window.clearTimeout(timer)
    if (!resp.ok) throw new Error('status error')
    const data = (await resp.json()) as {
      telegram_configured?: boolean
      gemini_configured?: boolean
    }
    return {
      telegramConfigured: Boolean(data.telegram_configured),
      geminiConfigured: Boolean(data.gemini_configured),
      backendReachable: true,
    }
  } catch {
    return {
      telegramConfigured: false,
      geminiConfigured: false,
      backendReachable: false,
    }
  }
}

export async function sendTelegramDispatchAlert(
  telemetry: TelemetryInput,
  triage: TriageResult,
  dispatch: DispatchResult,
  hospitals: HospitalFacility[],
  contextTag = 'Crash Confirmed',
): Promise<SyncAlertMeta> {
  const appleFullUrl = buildAppleMapsFullRouteUrl(
    telemetry.crash_lat,
    telemetry.crash_lng,
    dispatch.selected_hospital.lat,
    dispatch.selected_hospital.lng,
  )
  const googleFullUrl = buildGoogleMapsFullRouteUrl(
    telemetry.crash_lat,
    telemetry.crash_lng,
    dispatch.selected_hospital.lat,
    dispatch.selected_hospital.lng,
  )
  const bypassLine = dispatch.bypassed_hospitals[0]
    ? `\nSkipped full ER: ${dispatch.bypassed_hospitals[0].facility.name} (0 free beds)`
    : ''

  const localText =
    `GoldenHour AI — ${contextTag}\n` +
    `Severity: ${triage.triage_level} (${triage.severity_score}/100)\n` +
    `Location: ${telemetry.location_label}\n` +
    `Impact: ${telemetry.impact_g_force.toFixed(1)} G · ${telemetry.occupant_count} person(s)\n` +
    `Ambulance: ${dispatch.selected_ambulance.callsign} (${dispatch.selected_ambulance.tier}, ${dispatch.eta.ambulance_to_scene_min.toFixed(1)} min)\n` +
    `Hospital: ${dispatch.selected_hospital.name} (${dispatch.selected_hospital.available_trauma_beds} free beds)` +
    bypassLine

  const localMarkup = {
    inline_keyboard: [
      [
        { text: 'Apple Maps (Full Route)', url: appleFullUrl },
        { text: 'Google Maps (Full Route)', url: googleFullUrl },
      ],
    ],
  }
  const sentAt = new Date().toLocaleTimeString([], { hour12: false })

  // Secrets stay strictly on the FastAPI backend — never embedded in browser JS
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 5000)
    const resp = await fetch('/api/notify/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        telemetry,
        hospitals,
        context_tag: contextTag,
      }),
      signal: controller.signal,
    })
    window.clearTimeout(timer)
    if (resp.ok) {
      const data = (await resp.json()) as {
        sent?: boolean
        mode?: 'telegram' | 'preview' | 'error'
        status_text?: string
        preview_text?: string
        apple_maps_url?: string
        google_maps_url?: string
        reply_markup?: SyncAlertMeta['replyMarkup']
      }
      return {
        sent: Boolean(data.sent),
        mode: data.mode ?? (data.sent ? 'telegram' : 'preview'),
        statusText:
          data.status_text ??
          'Configure TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in backend .env to send live',
        previewText: data.preview_text ?? localText,
        mapsUrl: data.google_maps_url ?? googleFullUrl,
        appleMapsUrl: data.apple_maps_url ?? appleFullUrl,
        googleMapsUrl: data.google_maps_url ?? googleFullUrl,
        replyMarkup: data.reply_markup ?? localMarkup,
        sentAt,
      }
    }
  } catch {
    // Graceful preview fallback when running without backend
  }

  return {
    sent: false,
    mode: 'preview',
    statusText:
      'Safe preview mode — set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in backend .env to send live',
    previewText: localText,
    mapsUrl: googleFullUrl,
    appleMapsUrl: appleFullUrl,
    googleMapsUrl: googleFullUrl,
    replyMarkup: localMarkup,
    sentAt,
  }
}

function deterministicFirstAidAnswer(
  question: string,
  triage: TriageResult,
): string {
  const q = question.toLowerCase()
  if (q.includes('bleed') || q.includes('blood') || q.includes('cut')) {
    return 'Press a clean cloth firmly straight onto the bleeding spot. If blood soaks through, place another cloth on top without lifting the first one. Do not pull out glass or metal stuck in a wound.'
  }
  if (
    q.includes('move') ||
    q.includes('neck') ||
    q.includes('back') ||
    q.includes('spine') ||
    q.includes('pull')
  ) {
    return 'Do not move the person unless there is fire or immediate danger. Gently hold their head and neck still in a straight line until paramedics arrive.'
  }
  if (
    q.includes('breath') ||
    q.includes('cpr') ||
    q.includes('awake') ||
    q.includes('wake') ||
    q.includes('unconscious')
  ) {
    return 'Tap their shoulder and speak loudly. Watch their chest for 10 seconds to see if they breathe. If they are not breathing and you are trained, start firm pushes in the center of the chest.'
  }
  if (q.includes('helmet') || q.includes('bike') || q.includes('motorcycle')) {
    return 'Do not pull off a tight helmet. Keeping it on helps hold the neck steady until the ambulance crew arrives with neck support.'
  }
  if (
    q.includes('water') ||
    q.includes('food') ||
    q.includes('drink') ||
    q.includes('pill')
  ) {
    return 'Do not give water, food, or pills. They can cause choking if the injured person needs urgent hospital treatment.'
  }
  if (q.includes('fire') || q.includes('smoke') || q.includes('fuel')) {
    return 'Move away from smoke or leaking fuel. Only pull the person out if flames are right next to them, keeping the head and neck as straight as possible.'
  }
  if (
    q.includes('cold') ||
    q.includes('shake') ||
    q.includes('shock') ||
    q.includes('warm')
  ) {
    return 'Cover them lightly with a jacket or blanket to keep them warm, talk calmly, and keep watching their breathing until help arrives.'
  }
  return triage.spinal_risk
    ? 'Stay calm and keep clear of traffic. Because this crash has neck and back injury risk, do not move the person unless there is fire. Watch their breathing and press a clean cloth on heavy bleeding.'
    : 'Stay calm and keep clear of traffic. Check that they are breathing, press a clean cloth on any heavy bleeding, and keep them warm until the ambulance arrives.'
}

export async function askGeminiFirstAid(
  question: string,
  telemetry: TelemetryInput,
  triage: TriageResult,
): Promise<{ answer: string; source: 'gemini' | 'fallback'; label: string }> {
  const cleanQ = question.trim()
  if (!cleanQ) {
    return {
      answer:
        'Ask anything you see right now, like "heavy bleeding on arm", "not waking up", or "should I move them".',
      source: 'fallback',
      label: 'Built-in safety helper',
    }
  }

  // Calls backend proxy so GEMINI_API_KEY never touches the browser
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 7000)
    const resp = await fetch('/api/first-aid/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: cleanQ, telemetry }),
      signal: controller.signal,
    })
    window.clearTimeout(timer)
    if (resp.ok) {
      const data = (await resp.json()) as {
        answer?: string
        source?: 'gemini' | 'offline'
        status_text?: string
      }
      if (data.answer) {
        return {
          answer: data.answer,
          source: data.source === 'gemini' ? 'gemini' : 'fallback',
          label:
            data.status_text ??
            (data.source === 'gemini'
              ? 'Live Gemini AI (via server)'
              : 'Built-in safety helper'),
        }
      }
    }
  } catch {
    // Graceful local fallback below
  }

  return {
    answer: deterministicFirstAidAnswer(cleanQ, triage),
    source: 'fallback',
    label: 'Built-in safety helper (set GEMINI_API_KEY in backend .env for AI)',
  }
}
