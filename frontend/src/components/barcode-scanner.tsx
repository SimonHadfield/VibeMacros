'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import type { Html5Qrcode } from 'html5-qrcode'
import {
  hasFocusCapability,
  applyContinuousFocus,
  triggerTapRefocus,
  type FocusTrackLike,
} from '@/lib/camera-focus'

interface BarcodeScannerProps {
  onScan: (barcode: string) => void
  onClose: () => void
  isLookingUp?: boolean
}

const TRANSPARENT_POSTER =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export function BarcodeScanner({ onScan, onClose, isLookingUp = false }: BarcodeScannerProps) {
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [manualCode, setManualCode] = useState('')
  const [isStarting, setIsStarting] = useState(true)
  const [hasTorch, setHasTorch] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const [focusRing, setFocusRing] = useState<{ xPct: number; yPct: number; key: number } | null>(null)
  const [focusSupported, setFocusSupported] = useState<boolean | null>(null)
  const [focusHint, setFocusHint] = useState<string | null>(null)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const activeStreamRef = useRef<MediaStream | null>(null)
  const activeTrackRef = useRef<MediaStreamTrack | null>(null)
  const focusRingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focusHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focusSeqRef = useRef(0)
  const scannedProcessedRef = useRef(false)
  const containerId = 'vibe-barcode-scanner-view'

  const clearTimers = useCallback(() => {
    focusSeqRef.current += 1
    if (focusRingTimerRef.current) {
      clearTimeout(focusRingTimerRef.current)
      focusRingTimerRef.current = null
    }
    if (focusHintTimerRef.current) {
      clearTimeout(focusHintTimerRef.current)
      focusHintTimerRef.current = null
    }
    if (refocusTimerRef.current) {
      clearTimeout(refocusTimerRef.current)
      refocusTimerRef.current = null
    }
  }, [])

  const getLiveVideoTrack = useCallback((): MediaStreamTrack | null => {
    const current = activeTrackRef.current
    if (current && current.readyState === 'live') {
      return current
    }
    if (typeof document !== 'undefined') {
      const container = document.getElementById(containerId)
      const video = container?.querySelector('video') as HTMLVideoElement | null
      const stream = video?.srcObject as MediaStream | null
      const liveTrack = stream?.getVideoTracks?.()[0] ?? null
      if (liveTrack && liveTrack.readyState === 'live') {
        activeStreamRef.current = stream
        activeTrackRef.current = liveTrack
        return liveTrack
      }
    }
    return current ?? null
  }, [])

  const stopAllVideoTracks = useCallback(() => {
    // Stop tracks captured in ref
    if (activeStreamRef.current) {
      try {
        activeStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop()
          } catch {
            // ignore
          }
        })
      } catch {
        // ignore
      }
      activeStreamRef.current = null
    }
    activeTrackRef.current = null

    // Also stop any <video> elements left inside the container (prevents Android WebView locks)
    if (typeof document !== 'undefined') {
      const container = document.getElementById(containerId)
      if (container) {
        const videos = container.querySelectorAll('video')
        videos.forEach((video) => {
          const stream = video.srcObject as MediaStream | null
          if (stream && typeof stream.getTracks === 'function') {
            stream.getTracks().forEach((track) => {
              try {
                track.stop()
              } catch {
                // ignore
              }
            })
          }
          try {
            video.pause()
          } catch {
            // ignore
          }
          video.srcObject = null
        })
      }
    }
  }, [])

  const stopScanner = useCallback(async () => {
    clearTimers()
    if (scannerRef.current) {
      const instance = scannerRef.current
      scannerRef.current = null
      try {
        if (instance.isScanning) {
          await instance.stop()
        }
      } catch {
        // Ignore stop errors on unmount
      }
      try {
        await instance.clear()
      } catch {
        // Ignore clear errors on unmount
      }
    }
    stopAllVideoTracks()
    setHasTorch(false)
    setTorchOn(false)
  }, [clearTimers, stopAllVideoTracks])

  const handleClose = useCallback(async () => {
    await stopScanner()
    onClose()
  }, [stopScanner, onClose])

  const handleDetected = useCallback(
    async (decodedText: string) => {
      if (scannedProcessedRef.current) return
      scannedProcessedRef.current = true

      // Play soft haptic feedback if supported on mobile
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(50)
        } catch {
          // ignore
        }
      }

      await stopScanner()
      onScan(decodedText.trim())
    },
    [onScan, stopScanner]
  )

  const applyContinuousAutofocus = useCallback(async (track: MediaStreamTrack | null) => {
    await applyContinuousFocus(track as FocusTrackLike | null)
  }, [])

  useEffect(() => {
    let mounted = true
    scannedProcessedRef.current = false

    async function initScanner() {
      // Ensure any stale camera lock is fully released before starting a new stream
      await stopScanner()
      if (!mounted) return

      try {
        setIsStarting(true)
        setCameraError(null)

        // Dynamic import of Html5Qrcode to prevent SSR execution
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode')
        if (!mounted) return

        const qrScanner = new Html5Qrcode(containerId, {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
          ],
          verbose: false,
        })
        scannerRef.current = qrScanner

        const config = {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight)
            return {
              width: Math.floor(minEdge * 0.85),
              height: Math.floor(minEdge * 0.5), // rectangular ratio ideal for 1D barcodes
            }
          },
          aspectRatio: 1.0,
          videoConstraints: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        }

        // First argument must stay a 1-key facingMode object for html5-qrcode
        await qrScanner.start(
          { facingMode: 'environment' },
          config,
          (decodedText) => {
            handleDetected(decodedText)
          },
          () => {
            // Frame scan without barcode - expected, no action needed
          }
        )

        if (!mounted) {
          await stopScanner()
          return
        }

        // Ensure <video> plays inline immediately without Android WebView play-button overlay
        const container = document.getElementById(containerId)
        const video = container?.querySelector('video') as HTMLVideoElement | null
        if (video) {
          video.autoplay = true
          video.playsInline = true
          video.muted = true
          video.setAttribute('autoplay', '')
          video.setAttribute('playsinline', '')
          video.setAttribute('muted', '')
          video.setAttribute('poster', TRANSPARENT_POSTER)
          video.controls = false

          try {
            await video.play()
          } catch {
            // Autoplay promise may reject if browser briefly transitions state
          }

          const stream = video.srcObject as MediaStream | null
          const track = stream?.getVideoTracks?.()[0] ?? null
          activeStreamRef.current = stream
          activeTrackRef.current = track

          await applyContinuousAutofocus(track)
          if (mounted) {
            setFocusSupported(hasFocusCapability(track as FocusTrackLike | null))
          }

          // Check torch capability
          try {
            const caps =
              track && typeof track.getCapabilities === 'function'
                ? (track.getCapabilities() as any)
                : null
            if (caps && 'torch' in caps) {
              setHasTorch(true)
            }
          } catch {
            // Torch check not supported
          }
        }

        if (mounted) {
          setIsStarting(false)
        }
      } catch (err) {
        await stopScanner()
        if (!mounted) return
        setIsStarting(false)
        const errorMsg =
          err instanceof Error
            ? err.message
            : typeof err === 'string'
            ? err
            : 'Unable to access camera'

        if (errorMsg.includes('NotAllowedError') || errorMsg.includes('Permission')) {
          setCameraError(
            'Camera access denied. Grant camera permissions in app settings, tap Retry Camera, or enter the barcode numbers below.'
          )
        } else if (errorMsg.includes('NotReadableError')) {
          setCameraError(
            'Camera is currently busy or locked by another view. Close other camera apps and tap Retry Camera.'
          )
        } else if (errorMsg.includes('NotFoundError') || errorMsg.includes('DevicesNotFoundError')) {
          setCameraError('No camera found on this device. Please enter the barcode numbers below.')
        } else {
          setCameraError('Camera unavailable. Tap Retry Camera or enter the barcode numbers manually below.')
        }
      }
    }

    initScanner()

    return () => {
      mounted = false
      stopScanner()
    }
  }, [retryCount, handleDetected, stopScanner, applyContinuousAutofocus])

  const handleTapToFocus = async (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))

    const seq = ++focusSeqRef.current
    if (refocusTimerRef.current) {
      clearTimeout(refocusTimerRef.current)
      refocusTimerRef.current = null
    }

    const track = getLiveVideoTrack()
    const result = await triggerTapRefocus(
      track as FocusTrackLike | null,
      { x, y },
      (fn, delayMs) => {
        if (focusSeqRef.current !== seq) return
        refocusTimerRef.current = setTimeout(() => {
          if (focusSeqRef.current === seq) fn()
        }, delayMs)
      }
    )

    if (focusSeqRef.current !== seq) return

    if (result.focused) {
      setFocusHint(null)
      setFocusRing({ xPct: x * 100, yPct: y * 100, key: Date.now() })
      if (focusRingTimerRef.current) clearTimeout(focusRingTimerRef.current)
      focusRingTimerRef.current = setTimeout(() => setFocusRing(null), 700)
    } else {
      setFocusRing(null)
      setFocusHint('Autofocus managed by camera')
      if (focusHintTimerRef.current) clearTimeout(focusHintTimerRef.current)
      focusHintTimerRef.current = setTimeout(() => setFocusHint(null), 1800)
    }
  }

  const toggleTorch = async () => {
    if (!scannerRef.current || !hasTorch) return
    try {
      const nextTorch = !torchOn
      await scannerRef.current.applyVideoConstraints({
        // @ts-expect-error torch is valid in modern WebRTC video constraints
        advanced: [{ torch: nextTorch }],
      })
      setTorchOn(nextTorch)
    } catch {
      // ignore torch error
    }
  }

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = manualCode.trim()
    if (/^\d{4,18}$/.test(clean)) {
      await stopScanner()
      onScan(clean)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-black/95 text-white">
      {/* Top Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-800">
        <div>
          <h2 className="text-base font-bold text-white">Scan Barcode</h2>
          <p className="text-xs text-neutral-400">
            {focusSupported === false
              ? 'Position barcode inside the frame'
              : 'Position barcode inside the frame · tap video to refocus'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="p-2 text-neutral-400 hover:text-white rounded-full bg-neutral-900 transition-colors"
          aria-label="Close scanner"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Camera Viewfinder Area */}
      <div className="relative flex-1 flex flex-col items-center justify-center overflow-hidden p-4">
        {/* Tap-to-refocus wrapper around html5-qrcode container */}
        <div
          onPointerDown={handleTapToFocus}
          className="relative w-full max-w-sm aspect-square rounded-2xl overflow-hidden bg-neutral-900 border border-neutral-800 touch-manipulation"
        >
          <div id={containerId} className="w-full h-full" />

          {/* Animated tap-to-focus ring */}
          {focusRing && (
            <div
              key={focusRing.key}
              style={{
                left: `${focusRing.xPct}%`,
                top: `${focusRing.yPct}%`,
                borderColor: 'var(--accent)',
              }}
              className="pointer-events-none absolute w-14 h-14 -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 flex items-center justify-center animate-pulse"
            >
              <div
                style={{ backgroundColor: 'var(--accent)' }}
                className="w-1.5 h-1.5 rounded-full"
              />
            </div>
          )}

          {/* Subtle hint when WebView track lacks controllable focusMode */}
          {focusHint && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 border border-neutral-700 text-[11px] text-neutral-200 whitespace-nowrap">
              {focusHint}
            </div>
          )}
        </div>

        {/* Loading overlay */}
        {isStarting && !cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 pointer-events-none">
            <div
              style={{ borderTopColor: 'var(--accent)' }}
              className="w-10 h-10 border-4 border-neutral-700 rounded-full animate-spin mb-3"
            />
            <p className="text-sm text-neutral-300">Starting camera…</p>
          </div>
        )}

        {/* Product lookup spinner overlay */}
        {isLookingUp && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 z-20">
            <div
              style={{ borderTopColor: 'var(--accent)' }}
              className="w-10 h-10 border-4 border-neutral-700 rounded-full animate-spin mb-3"
            />
            <p className="text-sm font-medium text-white">Looking up nutrition data…</p>
          </div>
        )}

        {/* Flashlight toggle (if supported by device) */}
        {hasTorch && (
          <button
            type="button"
            onClick={toggleTorch}
            className={`absolute top-6 right-6 px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors ${
              torchOn ? 'bg-amber-400 text-black' : 'bg-neutral-800/80 text-white'
            }`}
          >
            <span>{torchOn ? '🔦 Flash On' : '🔦 Flash'}</span>
          </button>
        )}

        {/* Error notice + Retry button if camera fails */}
        {cameraError && (
          <div className="absolute inset-x-4 top-10 p-4 rounded-xl bg-neutral-900/95 border border-red-500/40 text-center">
            <p className="text-xs text-red-400 font-medium mb-1">Camera Notice</p>
            <p className="text-xs text-neutral-300 mb-3">{cameraError}</p>
            <button
              type="button"
              onClick={() => setRetryCount((c) => c + 1)}
              style={{ backgroundColor: 'var(--accent)' }}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-white active:opacity-80"
            >
              Retry Camera
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls: Manual Barcode Entry Fallback */}
      <div className="p-4 border-t border-neutral-800 bg-neutral-950">
        <form onSubmit={handleManualSubmit} className="max-w-sm mx-auto">
          <label htmlFor="manual-barcode-input" className="block text-xs text-neutral-400 mb-1.5 text-center">
            Having trouble scanning? Enter numbers below barcode:
          </label>
          <div className="flex gap-2">
            <input
              id="manual-barcode-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.replace(/\D/g, ''))}
              placeholder="e.g. 3017620422003"
              className="flex-1 bg-neutral-900 border border-neutral-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-neutral-500 text-center tracking-wider outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={manualCode.trim().length < 4 || isLookingUp}
              style={{ backgroundColor: 'var(--accent)' }}
              className="px-4 py-2.5 rounded-xl text-sm font-semibold text-white disabled:opacity-40 transition-opacity"
            >
              Search
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
