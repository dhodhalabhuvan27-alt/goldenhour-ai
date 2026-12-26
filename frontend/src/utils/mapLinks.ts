export type MapRouteMode = 'crash' | 'full'
export type PreferredMapPlatform = 'apple' | 'google'

function formatCoord(value: number): string {
  return value.toFixed(6)
}

function encodePair(lat: number, lng: number): string {
  return encodeURIComponent(`${formatCoord(lat)},${formatCoord(lng)}`)
}

export function buildGoogleMapsToCrashUrl(
  crashLat: number,
  crashLng: number,
): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodePair(crashLat, crashLng)}&travelmode=driving&dir_action=navigate`
}

export function buildGoogleMapsFullRouteUrl(
  crashLat: number,
  crashLng: number,
  hospLat: number,
  hospLng: number,
): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodePair(hospLat, hospLng)}&waypoints=${encodePair(crashLat, crashLng)}&travelmode=driving&dir_action=navigate`
}

export function buildAppleMapsToCrashUrl(
  crashLat: number,
  crashLng: number,
): string {
  return `https://maps.apple.com/?daddr=${encodePair(crashLat, crashLng)}&dirflg=d`
}

export function buildAppleMapsFullRouteUrl(
  crashLat: number,
  crashLng: number,
  hospLat: number,
  hospLng: number,
): string {
  return `https://maps.apple.com/directions?destination=${encodePair(hospLat, hospLng)}&waypoint=${encodePair(crashLat, crashLng)}&mode=driving&start=0`
}

export function detectPreferredMapPlatform(
  userAgent?: string,
): PreferredMapPlatform {
  const ua =
    userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')
  return /iPhone|iPad|iPod|Macintosh/i.test(ua) ? 'apple' : 'google'
}

export function buildMapLinks(
  crashLat: number,
  crashLng: number,
  hospLat: number,
  hospLng: number,
  mode: MapRouteMode,
): {
  appleUrl: string
  googleUrl: string
  preferred: PreferredMapPlatform
} {
  if (mode === 'crash') {
    return {
      appleUrl: buildAppleMapsToCrashUrl(crashLat, crashLng),
      googleUrl: buildGoogleMapsToCrashUrl(crashLat, crashLng),
      preferred: detectPreferredMapPlatform(),
    }
  }
  return {
    appleUrl: buildAppleMapsFullRouteUrl(crashLat, crashLng, hospLat, hospLng),
    googleUrl: buildGoogleMapsFullRouteUrl(crashLat, crashLng, hospLat, hospLng),
    preferred: detectPreferredMapPlatform(),
  }
}
