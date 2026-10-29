'use client'

import { useEffect, useRef, useState, useCallback } from 'react'
import type { Html5Qrcode } from 'html5-qrcode'

interface BarcodeScannerProps {
  onScan: (barcode: string) => void
  onClose: () => void
  isLookingUp?: boolean
}

export function BarcodeScanner({ onScan, onClose, isLookingUp = false }: BarcodeScannerProps) {
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [manualCode, setManualCode] = useState('')
  const [isStarting, setIsStarting] = useState(true)
  const [hasTorch, setHasTorch] = useState(false)
  const [torchOn, setTorchOn] = useState(false)

  const scannerRef = useRef<Html5Qrcode | null>(null)
  const scannedProcessedRef = useRef(false)
  const containerId = 'vibe-barcode-scanner-view'

  const stopScanner = useCallback(async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop()
        }
        await scannerRef.current.clear()
      } catch (err) {
        // Ignore stop errors on unmount
      }
      scannerRef.current = null
    }
  }, [])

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

  useEffect(() => {
    let mounted = true

    async function initScanner() {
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
        }

        // Prefer back camera (environment)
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

        if (mounted) {
          setIsStarting(false)
          // Check torch capability
          try {
            const capabilities = qrScanner.getRunningTrackCapabilities()
            if (capabilities && 'torch' in capabilities) {
              setHasTorch(true)
            }
          } catch {
            // Torch check not supported
          }
        }
      } catch (err) {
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
            'Camera access denied. Please grant camera permissions in your browser or enter the barcode numbers below.'
          )
        } else if (errorMsg.includes('NotFoundError') || errorMsg.includes('DevicesNotFoundError')) {
          setCameraError('No camera found on this device. Please enter the barcode numbers below.')
        } else {
          setCameraError('Camera unavailable. You can enter the barcode numbers manually below.')
        }
      }
    }

    initScanner()

    return () => {
      mounted = false
      stopScanner()
    }
  }, [handleDetected, stopScanner])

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

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = manualCode.trim()
    if (/^\d{4,18}$/.test(clean)) {
      stopScanner()
      onScan(clean)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white">
      {/* Top Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-800">
        <div>
          <h2 className="text-base font-bold text-white">Scan Barcode</h2>
          <p className="text-xs text-neutral-400">Position barcode inside the frame</p>
        </div>
        <button
          onClick={onClose}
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
        {/* html5-qrcode target container */}
        <div
          id={containerId}
          className="w-full max-w-sm aspect-square rounded-2xl overflow-hidden bg-neutral-900 border border-neutral-800"
        />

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
            onClick={toggleTorch}
            className={`absolute top-6 right-6 px-3 py-1.5 rounded-full text-xs font-medium flex items-center gap-1.5 transition-colors ${
              torchOn ? 'bg-amber-400 text-black' : 'bg-neutral-800/80 text-white'
            }`}
          >
            <span>{torchOn ? '🔦 Flash On' : '🔦 Flash'}</span>
          </button>
        )}

        {/* Error notice if camera fails */}
        {cameraError && (
          <div className="absolute inset-x-4 top-10 p-4 rounded-xl bg-neutral-900/95 border border-red-500/40 text-center">
            <p className="text-xs text-red-400 font-medium mb-1">Camera Notice</p>
            <p className="text-xs text-neutral-300">{cameraError}</p>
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

