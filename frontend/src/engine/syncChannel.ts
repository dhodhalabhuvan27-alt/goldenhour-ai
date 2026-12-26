import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js'
import type { HospitalFacility, TelemetryInput } from '../types/goldenhour'

export type SyncStatus = 'cloud' | 'local' | 'connecting'

export interface SyncAlertMeta {
  sent: boolean
  mode: 'telegram' | 'preview' | 'error'
  statusText: string
  previewText: string
  mapsUrl: string
  appleMapsUrl: string
  googleMapsUrl: string
  replyMarkup?: {
    inline_keyboard: Array<Array<{ text: string; url: string }>>
  }
  sentAt: string
}

export interface SyncSnapshot {
  telemetry: TelemetryInput
  hospitals: HospitalFacility[]
  hospitalSource: 'openstreetmap' | 'fallback' | 'synthetic'
  reservedHospitalId: string | null
  reservationCode: string | null
  lastAlert: SyncAlertMeta | null
  crashActive: boolean
  crashTimestamp: number | null
  updatedAt: number
}

export type SyncEvent =
  | { kind: 'crash_triggered'; telemetry: TelemetryInput; crashTimestamp: number; senderId: string }
  | { kind: 'clear_crash'; senderId: string }
  | { kind: 'hospital_beds_updated'; hospitalId: string; availableBeds: number; senderId: string }
  | { kind: 'hospitals_loaded'; hospitals: HospitalFacility[]; source: 'openstreetmap' | 'fallback' | 'synthetic'; senderId: string }
  | { kind: 'bed_reserved'; hospitalId: string; code: string; bedsReserved: number; senderId: string }
  | { kind: 'alert_sent'; alert: SyncAlertMeta; senderId: string }
  | { kind: 'request_state'; senderId: string }
  | { kind: 'state_snapshot'; snapshot: SyncSnapshot; senderId: string }

const STORAGE_KEY_PREFIX = 'goldenhour_sync_event_'
const ROOM_STORAGE_KEY = 'goldenhour_room_code'
const CHANNEL_PREFIX = 'goldenhour-live-room'

export function getInitialRoomCode(): string {
  if (typeof window === 'undefined') return 'demo'
  const params = new URLSearchParams(window.location.search)
  const fromUrl = params.get('room')?.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '')
  if (fromUrl) {
    window.localStorage.setItem(ROOM_STORAGE_KEY, fromUrl)
    return fromUrl
  }
  const saved = window.localStorage.getItem(ROOM_STORAGE_KEY)?.trim()
  if (saved) return saved
  return 'demo'
}

export function saveRoomCode(room: string): string {
  const clean = room.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '') || 'demo'
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(ROOM_STORAGE_KEY, clean)
  }
  return clean
}

export interface SyncTransport {
  senderId: string
  roomCode: string
  getStatus: () => SyncStatus
  send: (event: SyncEvent) => void
  destroy: () => void
}

export function createSyncTransport(
  roomCode: string,
  onEvent: (event: SyncEvent) => void,
  onStatusChange: (status: SyncStatus) => void,
): SyncTransport {
  const senderId = `tab_${Math.random().toString(36).slice(2, 9)}`
  const channelName = `${CHANNEL_PREFIX}-${roomCode}`
  const storageKey = `${STORAGE_KEY_PREFIX}${roomCode}`

  let status: SyncStatus = 'local'
  let bc: BroadcastChannel | null = null
  let supabase: SupabaseClient | null = null
  let rtChannel: RealtimeChannel | null = null

  const seenIds = new Set<string>()
  const handleIncoming = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return
    const payload = raw as { msgId?: string; event?: SyncEvent }
    const evt = payload.event ?? (raw as SyncEvent)
    if (!evt || typeof evt !== 'object' || !('kind' in evt)) return
    if (evt.senderId === senderId) return
    if (payload.msgId) {
      if (seenIds.has(payload.msgId)) return
      seenIds.add(payload.msgId)
      if (seenIds.size > 100) {
        const first = seenIds.values().next().value
        if (first) seenIds.delete(first)
      }
    }
    onEvent(evt)
  }

  // Always attach local BroadcastChannel + localStorage events so multi-tab demos work with zero setup
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      bc = new BroadcastChannel(channelName)
      bc.onmessage = (e) => handleIncoming(e.data)
    } catch {
      bc = null
    }
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key !== storageKey || !e.newValue) return
    try {
      handleIncoming(JSON.parse(e.newValue))
    } catch {
      // Ignore malformed JSON
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }

  // Attempt primary Supabase Realtime Broadcast when configured
  const supaUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim()
  const supaKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim()

  if (supaUrl && supaKey) {
    status = 'connecting'
    onStatusChange('connecting')
    try {
      supabase = createClient(supaUrl, supaKey, {
        realtime: { params: { eventsPerSecond: 10 } },
      })
      rtChannel = supabase.channel(channelName, {
        config: { broadcast: { self: false } },
      })
      rtChannel
        .on('broadcast', { event: 'gh_event' }, ({ payload }) => {
          handleIncoming(payload)
        })
        .subscribe((subStatus) => {
          if (subStatus === 'SUBSCRIBED') {
            status = 'cloud'
            onStatusChange('cloud')
            // Ask any already-open console for current state
            send({ kind: 'request_state', senderId })
          } else if (subStatus === 'CHANNEL_ERROR' || subStatus === 'TIMED_OUT') {
            status = 'local'
            onStatusChange('local')
          }
        })
    } catch {
      status = 'local'
      onStatusChange('local')
    }
  } else {
    status = 'local'
    onStatusChange('local')
    // Ask sibling tabs for active state
    window.setTimeout(() => send({ kind: 'request_state', senderId }), 120)
  }

  const send = (event: SyncEvent) => {
    const envelope = {
      msgId: `${senderId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      event,
    }
    if (bc) {
      try {
        bc.postMessage(envelope)
      } catch {
        // Ignore
      }
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(envelope))
      } catch {
        // Ignore storage quota errors
      }
    }
    if (rtChannel && status === 'cloud') {
      rtChannel.send({
        type: 'broadcast',
        event: 'gh_event',
        payload: envelope,
      })
    }
  }

  const destroy = () => {
    if (bc) {
      bc.close()
      bc = null
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
    if (supabase && rtChannel) {
      supabase.removeChannel(rtChannel)
    }
  }

  return {
    senderId,
    roomCode,
    getStatus: () => status,
    send,
    destroy,
  }
}
