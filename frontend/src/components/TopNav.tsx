import { QrCode, Settings } from 'lucide-react'
import type { SyncStatus } from '../engine/syncChannel'

export type AppRoute = '/' | '/sensor' | '/hospital'

interface TopNavProps {
  route: AppRoute
  onNavigate: (route: AppRoute) => void
  syncStatus: SyncStatus
  roomCode: string
  crashActive: boolean
  onOpenQr: () => void
  onOpenSettings: () => void
  onOpenReport: () => void
}

const ROUTES: { path: AppRoute; label: string }[] = [
  { path: '/', label: 'Dispatch' },
  { path: '/sensor', label: 'Phone Sensor' },
  { path: '/hospital', label: 'Hospital Beds' },
]

export function TopNav({
  route,
  onNavigate,
  syncStatus,
  roomCode,
  crashActive,
  onOpenQr,
  onOpenSettings,
  onOpenReport,
}: TopNavProps) {
  const statusText =
    syncStatus === 'cloud'
      ? `Live Cloud Sync (${roomCode})`
      : syncStatus === 'connecting'
        ? 'Connecting'
        : `Local Sync (${roomCode})`

  const statusColor =
    syncStatus === 'cloud'
      ? '#024442'
      : syncStatus === 'connecting'
        ? '#da6e00'
        : '#304f6e'

  return (
    <header className="sticky top-0 z-[900] bg-[#f4f1ec]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-5 py-3.5 lg:px-10">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-[#282828]"
          >
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-[1px]"
              style={{ backgroundColor: crashActive ? '#bf3922' : '#024442' }}
              aria-hidden="true"
            />
            <span className="text-[17px] font-semibold text-[#282828]">
              GoldenHour AI
            </span>
          </button>

          <div
            className="hidden items-center gap-2 text-[12px] text-[#5c5852] xl:flex"
            aria-live="polite"
          >
            <span
              className="inline-block h-1.5 w-1.5 rounded-[1px]"
              style={{ backgroundColor: statusColor }}
              aria-hidden="true"
            />
            <span>{statusText}</span>
          </div>
        </div>

        <nav
          aria-label="Application views"
          className="order-3 flex w-full items-center gap-6 overflow-x-auto sm:order-2 sm:w-auto"
        >
          {ROUTES.map((item) => {
            const active = route === item.path
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`relative shrink-0 pb-1.5 pt-1 text-[14px] font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-[#282828] ${
                  active
                    ? 'text-[#282828]'
                    : 'text-[#7f7a72] hover:text-[#282828]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#282828]" />
                )}
              </button>
            )
          })}
        </nav>

        <div className="order-2 flex items-center gap-1.5 sm:order-3">
          <button
            type="button"
            onClick={onOpenQr}
            title="Pair phone with QR code"
            className="inline-flex items-center gap-1.5 rounded-[2px] bg-[#e3d9c7] px-2.5 py-1.5 text-[12.5px] font-medium text-[#282828] hover:bg-[#d8ccb6]"
          >
            <QrCode className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Pair Phone</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Connections settings"
            title="Connections settings"
            className="inline-flex items-center rounded-[2px] bg-[#e3d9c7] p-1.5 text-[#282828] hover:bg-[#d8ccb6]"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenReport}
            className="ml-1 inline-flex items-center rounded-[2px] bg-[#bf3922] px-3.5 py-1.5 text-[12.5px] font-medium text-[#ffffff] hover:bg-[#a6301c]"
          >
            Report Crash
          </button>
        </div>
      </div>
    </header>
  )
}
