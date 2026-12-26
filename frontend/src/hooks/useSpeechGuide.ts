import { useCallback, useEffect, useRef, useState } from 'react'

export function useSpeechGuide() {
  const supported =
    typeof window !== 'undefined' && 'speechSynthesis' in window
  const [muted, setMuted] = useState(false)
  const [speakingId, setSpeakingId] = useState<string | null>(null)
  const mutedRef = useRef(muted)
  mutedRef.current = muted

  const stop = useCallback(() => {
    if (!supported) return
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Ignore synthesis cancel errors in restricted environments
    }
    setSpeakingId(null)
  }, [supported])

  const speak = useCallback(
    (text: string, id = 'all') => {
      if (!supported || mutedRef.current || !text.trim()) return
      try {
        window.speechSynthesis.cancel()
        const utterance = new SpeechSynthesisUtterance(text)
        utterance.rate = 0.98
        utterance.pitch = 1.0
        utterance.onstart = () => setSpeakingId(id)
        utterance.onend = () => setSpeakingId(null)
        utterance.onerror = () => setSpeakingId(null)
        window.speechSynthesis.speak(utterance)
      } catch {
        setSpeakingId(null)
      }
    },
    [supported],
  )

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev
      if (next && supported) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // Ignore
        }
        setSpeakingId(null)
      }
      return next
    })
  }, [supported])

  useEffect(() => {
    return () => {
      if (supported) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // Ignore
        }
      }
    }
  }, [supported])

  return {
    supported,
    muted,
    speakingId,
    speak,
    stop,
    toggleMute,
  }
}
