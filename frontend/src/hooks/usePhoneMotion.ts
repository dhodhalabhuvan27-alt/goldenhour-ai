import { useCallback, useEffect, useRef, useState } from 'react'

interface UsePhoneMotionOptions {
  onSpike: (gForce: number, speedDrop: number) => void
}

interface MotionEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

export function usePhoneMotion({ onSpike }: UsePhoneMotionOptions) {
  const supported =
    typeof window !== 'undefined' && 'DeviceMotionEvent' in window
  const [active, setActive] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string>(
    supported
      ? 'Tap to listen to your phone motion sensor'
      : 'This device does not have a motion sensor — use the sliders above',
  )
  const lastSpikeRef = useRef(0)
  const onSpikeRef = useRef(onSpike)
  onSpikeRef.current = onSpike

  const stop = useCallback(() => {
    setActive(false)
    setStatusMessage('Phone motion paused')
  }, [])

  const start = useCallback(async () => {
    if (!supported) {
      setStatusMessage(
        'This device does not have a motion sensor — use the sliders above',
      )
      return
    }

    const dme = window.DeviceMotionEvent as unknown as MotionEventWithPermission
    if (typeof dme.requestPermission === 'function') {
      try {
        const perm = await dme.requestPermission()
        if (perm !== 'granted') {
          setStatusMessage('Motion permission denied — use the sliders instead')
          return
        }
      } catch {
        setStatusMessage('Could not start phone motion sensor')
        return
      }
    }

    setActive(true)
    setStatusMessage('Listening — shake your phone firmly to test a crash alert')
  }, [supported])

  useEffect(() => {
    if (!active || !supported) return

    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity ?? event.acceleration
      if (!acc) return
      const x = acc.x ?? 0
      const y = acc.y ?? 0
      const z = acc.z ?? 0
      // Convert acceleration magnitude relative to gravity (9.81 m/s^2)
      const mag = Math.sqrt(x * x + y * y + z * z)
      const net = Math.abs(mag - 9.81)
      if (net > 10.5) {
        const now = Date.now()
        if (now - lastSpikeRef.current < 3500) return
        lastSpikeRef.current = now
        const scaledG = Math.min(48, Math.max(14, Number((net * 2.1).toFixed(1))))
        const scaledDrop = Math.min(130, Math.round(scaledG * 2.7))
        setStatusMessage(`Shake detected (${scaledG.toFixed(1)} G) — sent live`)
        onSpikeRef.current(scaledG, scaledDrop)
      }
    }

    window.addEventListener('devicemotion', handleMotion)
    return () => window.removeEventListener('devicemotion', handleMotion)
  }, [active, supported])

  return { supported, active, statusMessage, start, stop }
}
