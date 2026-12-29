'use client'

import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import {
  extractTextWithBrowserOcr,
  parseNutritionLabelText,
  type ParsedNutritionLabel,
} from '@/lib/nutrition-ocr'

export interface NutritionLabelApplyPayload {
  calories: string
  protein_g: string
  carbs_g: string
  fat_g: string
  serving_g: string
  basis: ParsedNutritionLabel['basis']
}

interface NutritionLabelScannerProps {
  onApply: (payload: NutritionLabelApplyPayload) => void
  onClose: () => void
}

function readFileAsDataUrl(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(file)
    } catch {
      resolve(null)
    }
  })
}

export function NutritionLabelScanner({ onApply, onClose }: NutritionLabelScannerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [mounted, setMounted] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [ocrProgress, setOcrProgress] = useState(0)
  const [ocrStage, setOcrStage] = useState('Reading label…')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [statusIsError, setStatusIsError] = useState(false)
  const [rawText, setRawText] = useState('')
  const [showRawText, setShowRawText] = useState(false)

  const [calories, setCalories] = useState('')
  const [protein, setProtein] = useState('')
  const [carbs, setCarbs] = useState('')
  const [fat, setFat] = useState('')
  const [servingG, setServingG] = useState('100')
  const [basis, setBasis] = useState<'per_100g' | 'per_serving'>('per_100g')
  const [confidence, setConfidence] = useState<ParsedNutritionLabel['confidence'] | null>(null)

  useEffect(() => {
    setMounted(true)
  }, [])

  function applyParsed(parsed: ParsedNutritionLabel): number {
    let foundCount = 0
    if (parsed.calories !== undefined) {
      setCalories(String(parsed.calories))
      foundCount++
    }
    if (parsed.protein_g !== undefined) {
      setProtein(String(parsed.protein_g))
      foundCount++
    }
    if (parsed.carbs_g !== undefined) {
      setCarbs(String(parsed.carbs_g))
      foundCount++
    }
    if (parsed.fat_g !== undefined) {
      setFat(String(parsed.fat_g))
      foundCount++
    }
    if (parsed.basis === 'per_serving') {
      setBasis('per_serving')
      setServingG(parsed.serving_g !== undefined ? String(parsed.serving_g) : '')
    } else if (parsed.basis === 'per_100g') {
      setBasis('per_100g')
      setServingG(parsed.serving_g !== undefined ? String(parsed.serving_g) : '100')
    } else if (parsed.serving_g !== undefined) {
      setServingG(String(parsed.serving_g))
    }
    setConfidence(parsed.confidence)
    return foundCount
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Reset so picking or retaking the same file still fires onChange on Android WebView
    e.target.value = ''
    if (!file) return

    setIsProcessing(true)
    setOcrProgress(5)
    setOcrStage('Reading label…')
    setStatusMsg(null)
    setStatusIsError(false)

    // Use Data URL instead of blob: URL for reliable Android WebView thumbnail rendering
    const dataUrl = await readFileAsDataUrl(file)
    if (dataUrl) {
      setPreviewUrl(dataUrl)
    }

    try {
      const result = await extractTextWithBrowserOcr(file, {
        onProgress: ({ status, progress }) => {
          const pct = Math.round(Math.max(0.05, Math.min(1, progress)) * 100)
          setOcrProgress(pct)
          if (/recogniz/i.test(status)) {
            setOcrStage(`Reading label… ${pct}%`)
          } else if (/loading|init/i.test(status)) {
            setOcrStage(`Loading offline OCR… ${pct}%`)
          } else {
            setOcrStage(`Reading label… ${pct}%`)
          }
        },
      })

      if (result.text.trim()) {
        setRawText(result.text)
        const parsed = parseNutritionLabelText(result.text)
        const foundCount = applyParsed(parsed)
        setShowRawText(true)

        if (foundCount === 0) {
          setStatusIsError(true)
          setStatusMsg(
            `Text read via ${result.engine}, but no nutrition numbers were matched. Check or edit the raw text below and tap Parse Text, or enter values manually.`
          )
        } else if (parsed.confidence === 'high') {
          setStatusIsError(false)
          setStatusMsg(
            `Parsed ${foundCount}/4 values via ${result.engine} — inspect the raw text & fields below before applying.`
          )
        } else {
          setStatusIsError(false)
          setStatusMsg(
            `Partial read (${foundCount}/4 values) via ${result.engine} — verify and fill any missing fields below.`
          )
        }
      } else if (!result.supported) {
        setShowRawText(true)
        setStatusIsError(true)
        setStatusMsg(
          result.error
            ? `Could not run OCR: ${result.error}. Enter values while viewing your photo, or paste label text below.`
            : 'Offline OCR failed to initialize on this device. Enter values while viewing your photo, or paste label text below.'
        )
      } else {
        setShowRawText(true)
        setStatusIsError(true)
        setStatusMsg(
          'No readable text detected in this photo. Try a closer, well-lit flat shot of the nutrition table, or enter the values below.'
        )
      }
    } catch (err) {
      setShowRawText(true)
      setStatusIsError(true)
      setStatusMsg(
        `OCR error: ${err instanceof Error ? err.message : 'Unexpected failure'}. Please enter values manually.`
      )
    } finally {
      setIsProcessing(false)
      setOcrProgress(0)
    }
  }

  function handleReparse() {
    if (!rawText.trim()) return
    const parsed = parseNutritionLabelText(rawText)
    const foundCount = applyParsed(parsed)
    setStatusIsError(foundCount === 0)
    setStatusMsg(
      foundCount === 0
        ? 'No nutrition numbers matched in the text above. You can type them directly into the fields.'
        : `Re-parsed ${foundCount}/4 values (${parsed.confidence} confidence). Please verify every field.`
    )
  }

  function handleApply() {
    const resolvedGrams =
      basis === 'per_100g'
        ? '100'
        : servingG.trim() || '100'

    onApply({
      calories: calories.trim(),
      protein_g: protein.trim(),
      carbs_g: carbs.trim(),
      fat_g: fat.trim(),
      serving_g: resolvedGrams,
      basis,
    })
  }

  const canApply = Boolean(calories.trim() || protein.trim())

  const modalContent = (
    <div
      style={{
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))',
      }}
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3"
    >
      <div
        className="vm-card w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label="Scan Nutrition Label"
      >
        {/* Pinned Header */}
        <div
          style={{ borderBottom: '1px solid var(--border)' }}
          className="flex items-center justify-between px-5 py-3.5 shrink-0"
        >
          <h2 style={{ color: 'var(--text-primary)' }} className="text-base font-bold">
            Scan Nutrition Label
          </h2>
          <button
            type="button"
            onClick={onClose}
            style={{ color: 'var(--text-muted)' }}
            className="text-lg leading-none px-2 py-1"
            aria-label="Close nutrition label scanner"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Camera / File capture */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isProcessing}
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px dashed var(--accent)',
              color: 'var(--text-primary)',
            }}
            className="w-full rounded-xl py-3 text-sm font-semibold mb-3 transition-opacity active:opacity-80 disabled:opacity-60"
          >
            {isProcessing
              ? ocrStage
              : previewUrl
              ? '📷 Retake / Choose Photo'
              : '📷 Take Photo of Nutrition Table'}
          </button>

          {/* Progress indicator while OCR runs */}
          {isProcessing && (
            <div
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
              }}
              className="rounded-xl p-3 mb-3"
            >
              <div className="flex items-center gap-2.5 mb-2">
                <div
                  style={{
                    borderColor: 'var(--border)',
                    borderTopColor: 'var(--accent)',
                  }}
                  className="w-4 h-4 rounded-full border-2 animate-spin shrink-0"
                />
                <p style={{ color: 'var(--text-primary)' }} className="text-xs font-medium tabular-nums">
                  {ocrStage}
                </p>
              </div>
              <div className="vm-progress-track">
                <div
                  style={{
                    backgroundColor: 'var(--accent)',
                    width: `${ocrProgress}%`,
                    height: '100%',
                    borderRadius: 'var(--progress-radius)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            </div>
          )}

          {/* Thumbnail preview */}
          {previewUrl && (
            <div
              style={{ border: '1px solid var(--border)', backgroundColor: 'var(--bg-secondary)' }}
              className="rounded-xl overflow-hidden mb-3 max-h-44 flex items-center justify-center"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt="Captured nutrition label"
                className="max-h-44 w-full object-contain"
              />
            </div>
          )}

          {statusMsg && (
            <p
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: `1px solid ${statusIsError ? '#F59E0B' : 'var(--border)'}`,
                color: statusIsError ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
              className="text-xs rounded-xl px-3 py-2 mb-3 leading-relaxed"
            >
              {statusMsg}
              {confidence && !statusIsError && (
                <span style={{ color: 'var(--accent)' }} className="font-semibold ml-1">
                  ({confidence})
                </span>
              )}
            </p>
          )}

          {/* Basis toggle */}
          <div
            style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
            className="flex rounded-lg p-1 gap-1 mb-3"
          >
            {(
              [
                { id: 'per_100g', label: 'Per 100g' },
                { id: 'per_serving', label: 'Per Serving' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBasis(opt.id)}
                style={
                  basis === opt.id
                    ? { backgroundColor: 'var(--accent)', color: '#fff' }
                    : { color: 'var(--text-muted)' }
                }
                className="flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors"
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Review / edit fields */}
          <div className="grid grid-cols-2 gap-3 mb-3">
            {[
              { id: 'ocr-cal', label: 'Calories (kcal)', value: calories, setter: setCalories, placeholder: 'e.g. 363' },
              { id: 'ocr-prot', label: 'Protein (g)', value: protein, setter: setProtein, placeholder: 'e.g. 24.5' },
              { id: 'ocr-carb', label: 'Carbs (g)', value: carbs, setter: setCarbs, placeholder: 'e.g. 42' },
              { id: 'ocr-fat', label: 'Fat (g)', value: fat, setter: setFat, placeholder: 'e.g. 9.2' },
            ].map(({ id, label, value, setter, placeholder }) => (
              <div key={id}>
                <label
                  htmlFor={id}
                  style={{ color: 'var(--text-muted)' }}
                  className="block text-[11px] uppercase tracking-wider font-medium mb-1"
                >
                  {label}
                </label>
                <input
                  id={id}
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0"
                  value={value}
                  onChange={(e) => setter(e.target.value)}
                  placeholder={placeholder}
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
                />
              </div>
            ))}
          </div>

          {basis === 'per_serving' && (
            <div className="mb-3">
              <label
                htmlFor="ocr-serving"
                style={{ color: 'var(--text-muted)' }}
                className="block text-[11px] uppercase tracking-wider font-medium mb-1"
              >
                Serving Size (g)
              </label>
              <input
                id="ocr-serving"
                type="number"
                inputMode="decimal"
                step="0.1"
                min="0"
                value={servingG}
                onChange={(e) => setServingG(e.target.value)}
                placeholder="e.g. 55"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
                className="w-full rounded-lg px-3 py-2 text-sm outline-none tabular-nums"
              />
            </div>
          )}

          {/* Collapsible raw text paste / re-parse */}
          <div>
            <button
              type="button"
              onClick={() => setShowRawText((s) => !s)}
              style={{ color: 'var(--text-muted)' }}
              className="text-xs underline decoration-dotted"
            >
              {showRawText ? 'Hide raw OCR text' : 'Paste or edit raw label text'}
            </button>

            {showRawText && (
              <div className="mt-2 flex flex-col gap-2">
                <textarea
                  rows={4}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="OCR text will appear here (or paste label text manually, e.g. Per 100g, Energy 1520kJ / 363kcal, Protein 24.5g, Carbs 42g, Fat 9.2g)"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-full rounded-lg px-3 py-2 text-xs outline-none font-mono"
                />
                <button
                  type="button"
                  onClick={handleReparse}
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--accent)',
                  }}
                  className="self-end rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Parse Text
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pinned Footer (never covered by BottomNav) */}
        <div
          style={{
            borderTop: '1px solid var(--border)',
            backgroundColor: 'var(--bg-card)',
          }}
          className="grid grid-cols-2 gap-2.5 px-5 py-3.5 shrink-0"
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
            }}
            className="vm-btn py-3 text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={!canApply}
            style={{
              backgroundColor: 'var(--accent)',
              opacity: !canApply ? 0.5 : 1,
            }}
            className="vm-btn py-3 text-sm font-semibold text-white"
          >
            Apply to Form
          </button>
        </div>
      </div>
    </div>
  )

  if (!mounted || typeof document === 'undefined') return null
  return createPortal(modalContent, document.body)
}
