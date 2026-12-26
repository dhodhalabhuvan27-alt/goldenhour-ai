import { useEffect, useState } from 'react'
import { X, Check, ShieldCheck } from 'lucide-react'
import {
  fetchServerIntegrationStatus,
  type IntegrationSettings,
  type ServerIntegrationStatus,
} from '../engine/externalAlerts'

interface IntegrationsDrawerProps {
  open: boolean
  settings: IntegrationSettings
  syncStatus: 'cloud' | 'local' | 'connecting'
  onSave: (next: IntegrationSettings) => void
  onClose: () => void
}

export function IntegrationsDrawer({
  open,
  settings,
  syncStatus,
  onSave,
  onClose,
}: IntegrationsDrawerProps) {
  const [roomCode, setRoomCode] = useState(settings.roomCode)
  const [savedFlag, setSavedFlag] = useState(false)
  const [serverStatus, setServerStatus] = useState<ServerIntegrationStatus>({
    telegramConfigured: false,
    geminiConfigured: false,
    backendReachable: false,
  })

  useEffect(() => {
    if (!open) return
    setRoomCode(settings.roomCode)
    setSavedFlag(false)
    fetchServerIntegrationStatus().then(setServerStatus)
  }, [open, settings.roomCode])

  if (!open) return null

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSave({
      roomCode:
        roomCode.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '') || 'demo',
    })
    setSavedFlag(true)
    window.setTimeout(() => {
      setSavedFlag(false)
      onClose()
    }, 550)
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex justify-end bg-[#282828]/45"
      role="dialog"
      aria-modal="true"
      aria-label="Connections settings"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-md flex-col bg-[#ffffff] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold text-[#282828]">
              Connections & Safety
            </h2>
            <p className="mt-1 text-[13px] text-[#5c5852]">
              API keys are kept strictly on the backend server, never in the
              browser
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-[2px] bg-[#f4f1ec] p-2 text-[#5c5852] hover:bg-[#e3d9c7] hover:text-[#282828]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-6 flex flex-1 flex-col gap-5 overflow-y-auto"
        >
          <div className="border-l-[3px] border-[#024442] bg-[#e6efec] p-4 text-[13px]">
            <div className="flex items-center gap-2 font-semibold text-[#024442]">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>Zero secret keys exposed in frontend</span>
            </div>
            <p className="mt-1 text-[#35544e]">
              Telegram and Gemini requests proxy through FastAPI so tokens never
              appear in client code or browser storage
            </p>
          </div>

          <div className="space-y-2.5 bg-[#f4f1ec] p-4 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-[#5c5852]">Multi-device sync</span>
              <span className="font-medium text-[#282828]">
                {syncStatus === 'cloud' ? 'Supabase Cloud' : 'Local Multi-Tab'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5c5852]">Telegram alerts</span>
              <span
                className="font-medium"
                style={{
                  color: serverStatus.telegramConfigured ? '#024442' : '#7f7a72',
                }}
              >
                {serverStatus.telegramConfigured
                  ? 'Configured on server'
                  : 'Preview mode'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5c5852]">Gemini first-aid AI</span>
              <span
                className="font-medium"
                style={{
                  color: serverStatus.geminiConfigured ? '#024442' : '#7f7a72',
                }}
              >
                {serverStatus.geminiConfigured
                  ? 'Configured on server'
                  : 'Built-in helper'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#5c5852]">Hospitals & routing</span>
              <span className="font-medium text-[#024442]">
                Overpass + OSRM (no key needed)
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="int-room"
              className="block text-[13px] font-medium text-[#282828]"
            >
              Room code (public)
            </label>
            <input
              id="int-room"
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value)}
              placeholder="demo"
              className="mt-1.5 w-full rounded-[2px] border border-[#d8d1c5] bg-[#f4f1ec] px-3 py-2 font-mono text-[13px] text-[#282828] focus:border-[#282828] focus:outline-none"
            />
            <p className="mt-1 text-[12px] text-[#7f7a72]">
              Devices using the same room code stay synced together
            </p>
          </div>

          <div className="bg-[#f4f1ec] p-4 text-[12px] text-[#5c5852]">
            <div className="font-semibold text-[#282828]">
              How to enable live server keys safely
            </div>
            <pre className="mt-2 overflow-x-auto bg-[#ffffff] p-3 font-mono text-[11px] leading-relaxed text-[#282828]">
{`cp .env.example .env
# Edit .env (never commit it):
TELEGRAM_BOT_TOKEN=...
TELEGRAM_CHAT_ID=...
GEMINI_API_KEY=...`}
            </pre>
            <p className="mt-2">
              Restart <span className="font-mono">./start.sh</span> after saving
              <span className="font-mono"> .env</span>. Never prefix secrets
              with <span className="font-mono">VITE_</span>.
            </p>
          </div>

          <div className="mt-auto pt-3">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-2 rounded-[2px] bg-[#282828] px-4 py-2.5 text-[13.5px] font-medium text-[#f4f1ec] hover:bg-[#3a3632]"
            >
              {savedFlag ? (
                <>
                  <Check className="h-4 w-4 text-[#8ee3b6]" />
                  <span>Saved</span>
                </>
              ) : (
                <span>Save room code</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
