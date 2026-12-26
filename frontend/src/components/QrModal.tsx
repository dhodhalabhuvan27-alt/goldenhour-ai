import { QRCodeSVG } from 'qrcode.react'
import { X, Copy, Check } from 'lucide-react'
import { useState } from 'react'

interface QrModalProps {
  open: boolean
  roomCode: string
  onClose: () => void
  onNavigate: (path: string) => void
}

export function QrModal({ open, roomCode, onClose, onNavigate }: QrModalProps) {
  const [copied, setCopied] = useState<string | null>(null)
  if (!open) return null

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  const sensorUrl = `${origin}/sensor?room=${encodeURIComponent(roomCode)}`
  const hospitalUrl = `${origin}/hospital?room=${encodeURIComponent(roomCode)}`

  const copyText = (key: string, url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {})
    setCopied(key)
    window.setTimeout(() => setCopied(null), 1600)
  }

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-[#282828]/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pair phones with QR codes"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#ffffff] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[21px] font-semibold text-[#282828]">
              Open on Your Phone
            </h2>
            <p className="mt-1 text-[13.5px] text-[#5c5852]">
              Scan either square code to connect another phone into live room{' '}
              <span className="font-mono font-medium text-[#282828]">
                {roomCode}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="rounded-[2px] bg-[#f4f1ec] p-2 text-[#5c5852] hover:bg-[#e3d9c7] hover:text-[#282828]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div className="bg-[#f4f1ec] p-5 text-center">
            <div className="mx-auto inline-block bg-[#ffffff] p-3">
              <QRCodeSVG
                value={sensorUrl}
                size={156}
                bgColor="#ffffff"
                fgColor="#282828"
                level="M"
              />
            </div>
            <div className="mt-4 text-[15px] font-semibold text-[#282828]">
              Crash Sensor Phone
            </div>
            <p className="mt-1 text-[12.5px] text-[#5c5852]">
              Detects phone shake, shares GPS, and speaks first-aid steps
            </p>
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate('/sensor')
                  onClose()
                }}
                className="rounded-[2px] bg-[#282828] px-3 py-1.5 text-[12.5px] font-medium text-[#f4f1ec] hover:bg-[#3a3632]"
              >
                Open here
              </button>
              <button
                type="button"
                onClick={() => copyText('sensor', sensorUrl)}
                className="inline-flex items-center gap-1 rounded-[2px] bg-[#ffffff] px-3 py-1.5 text-[12.5px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
              >
                {copied === 'sensor' ? (
                  <Check className="h-3.5 w-3.5 text-[#024442]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'sensor' ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>
          </div>

          <div className="bg-[#f4f1ec] p-5 text-center">
            <div className="mx-auto inline-block bg-[#ffffff] p-3">
              <QRCodeSVG
                value={hospitalUrl}
                size={156}
                bgColor="#ffffff"
                fgColor="#282828"
                level="M"
              />
            </div>
            <div className="mt-4 text-[15px] font-semibold text-[#282828]">
              Hospital Bed Desk
            </div>
            <p className="mt-1 text-[12.5px] text-[#5c5852]">
              Change free bed counts live to watch the ambulance reroute
            </p>
            <div className="mt-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate('/hospital')
                  onClose()
                }}
                className="rounded-[2px] bg-[#024442] px-3 py-1.5 text-[12.5px] font-medium text-[#f4f1ec] hover:bg-[#035956]"
              >
                Open here
              </button>
              <button
                type="button"
                onClick={() => copyText('hospital', hospitalUrl)}
                className="inline-flex items-center gap-1 rounded-[2px] bg-[#ffffff] px-3 py-1.5 text-[12.5px] font-medium text-[#282828] hover:bg-[#e3d9c7]"
              >
                {copied === 'hospital' ? (
                  <Check className="h-3.5 w-3.5 text-[#024442]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'hospital' ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>
          </div>
        </div>

        <p className="mt-5 text-[12px] text-[#7f7a72]">
          Tip: On localhost, other tabs on this computer sync automatically. To
          pair a separate phone over cellular, deploy to Netlify HTTPS and add
          your Supabase keys.
        </p>
      </div>
    </div>
  )
}
