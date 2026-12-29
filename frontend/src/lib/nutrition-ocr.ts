// =============================================================================
// lib/nutrition-ocr.ts — Nutrition Label Text Parser & Offline Tesseract.js OCR
// VibeMacros
//
// Lightweight client-side parser for UK/EU ("Energy kJ/kcal", "Per 100g") and
// US ("Calories", "Serving size (Xg)") nutrition labels. Uses dynamically
// imported `tesseract.js` with local offline assets (/tesseract/*) as the
// default fallback when no custom adapter or remote OCR URL is configured.
// Always surfaces parsed numbers for user review/editing — never logs silently.
// =============================================================================

export const OCR_ENDPOINT_STORAGE_KEY = 'vibemacros_ocr_endpoint'
export const OCR_MAX_DIM = 1600
export const OCR_PSM_MODE: string = '6'
export const OCR_FALLBACK_PSM_MODE: string = '4'
export const OCR_ROTATE_AUTO: boolean = false

function buildIntegralImage(grays: Uint8Array, width: number, height: number): Float64Array {
  const stride = width + 1
  const sat = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let rowSum = 0
    const rowOff = y * width
    const satRow = (y + 1) * stride
    const prevRow = y * stride
    for (let x = 0; x < width; x++) {
      rowSum += grays[rowOff + x]
      sat[satRow + x + 1] = sat[prevRow + x + 1] + rowSum
    }
  }
  return sat
}

function suppressLongTableLines(
  gray: Uint8Array,
  width: number,
  height: number,
  darkThresh = 145,
  hRatio = 0.14,
  vRatio = 0.08
): void {
  const minH = Math.round(width * hRatio)
  const minV = Math.round(height * vRatio)
  const mask = new Uint8Array(width * height)

  // Horizontal lines
  for (let y = 0; y < height; y++) {
    let run = 0
    const row = y * width
    for (let x = 0; x <= width; x++) {
      if (x < width && gray[row + x] < darkThresh) {
        run++
      } else {
        if (run >= minH) {
          for (let k = x - run; k < x; k++) mask[row + k] = 1
        }
        run = 0
      }
    }
  }

  // Vertical lines (thin check prevents erasing tall digit stems like "1")
  for (let x = 0; x < width; x++) {
    let run = 0
    for (let y = 0; y <= height; y++) {
      if (y < height && gray[y * width + x] < darkThresh) {
        run++
      } else {
        if (run >= minV) {
          for (let k = y - run; k < y; k++) mask[k * width + x] = 1
        }
        run = 0
      }
    }
  }

  for (let i = 0; i < width * height; i++) {
    if (mask[i]) gray[i] = 255
  }
}

/**
 * Pure pixel-level RGBA preprocessor shared between the browser canvas pipeline
 * and the Node benchmark script (scripts/test-ocr.mjs).
 * Mutates `pixels` in place:
 * 1) Luminance grayscale conversion
 * 2) Integral-image local background normalization (whitens yellow/coloured
 *    packaging, shadows, and glare while keeping anti-aliased dark text crisp)
 * 3) Long straight table-border suppression (horizontal & vertical runs)
 */
export function preprocessRgbaForOcr(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options?: { suppressLines?: boolean }
): void {
  const totalPixels = width * height
  if (totalPixels <= 0) return

  const grays = new Uint8Array(totalPixels)
  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    grays[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2])
  }

  const sat = buildIntegralImage(grays, width, height)
  const stride = width + 1
  const radius = Math.max(12, Math.round(Math.min(width, height) / 40))
  const out = new Uint8Array(totalPixels)

  for (let y = 0; y < height; y++) {
    const y0 = y - radius > 0 ? y - radius : 0
    const y1 = y + radius + 1 < height ? y + radius + 1 : height
    const yOff = y * width
    const sY0 = y0 * stride
    const sY1 = y1 * stride
    for (let x = 0; x < width; x++) {
      const x0 = x - radius > 0 ? x - radius : 0
      const x1 = x + radius + 1 < width ? x + radius + 1 : width
      const area = (x1 - x0) * (y1 - y0)
      const mean =
        (sat[sY1 + x1] - sat[sY0 + x1] - sat[sY1 + x0] + sat[sY0 + x0]) / area || 1
      const i = yOff + x
      const ratio = grays[i] / mean
      if (ratio >= 0.90) {
        out[i] = 255
      } else if (ratio <= 0.55) {
        out[i] = 0
      } else {
        out[i] = Math.round(((ratio - 0.55) / 0.35) * 255)
      }
    }
  }

  if (options?.suppressLines !== false) {
    suppressLongTableLines(out, width, height)
  }

  for (let i = 0, p = 0; i < totalPixels; i++, p += 4) {
    const v = out[i]
    pixels[p] = v
    pixels[p + 1] = v
    pixels[p + 2] = v
  }
}

/**
 * Estimates skew angle (in degrees, range [-32, +32]) using Sobel-like edge
 * magnitude horizontal projection variance on a compact grayscale buffer.
 * Positive return value = rotate counter-clockwise by that many degrees.
 */
export function estimateSkewAngle(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): number {
  if (width < 40 || height < 40) return 0

  // Box-average downsample to ~240px wide grayscale map (avoids aliasing thin table rules)
  const tw = Math.min(240, width)
  const th = Math.max(20, Math.round((height * tw) / width))
  const gray = new Float32Array(tw * th)
  for (let y = 0; y < th; y++) {
    const sy0 = Math.floor((y * height) / th)
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * height) / th))
    for (let x = 0; x < tw; x++) {
      const sx0 = Math.floor((x * width) / tw)
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * width) / tw))
      let sum = 0
      let cnt = 0
      for (let sy = sy0; sy < sy1 && sy < height; sy++) {
        const row = sy * width
        for (let sx = sx0; sx < sx1 && sx < width; sx++) {
          const p = (row + sx) * 4
          sum += 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]
          cnt++
        }
      }
      gray[y * tw + x] = cnt > 0 ? sum / cnt : 0
    }
  }

  // Clamped Sobel-Y edge map isolates horizontal text baselines & table rules
  // without being distracted by vertical packaging borders or logos.
  const edges = new Float32Array(tw * th)
  for (let y = 1; y < th - 1; y++) {
    const row = y * tw
    for (let x = 1; x < tw - 1; x++) {
      const idx = row + x
      const gy =
        gray[idx + tw - 1] +
        2 * gray[idx + tw] +
        gray[idx + tw + 1] -
        (gray[idx - tw - 1] + 2 * gray[idx - tw] + gray[idx - tw + 1])
      edges[idx] = Math.min(255, Math.abs(gy))
    }
  }

  const cx = tw / 2
  const cy = th / 2
  const mx = Math.floor(tw / 8)
  const my = Math.floor(th / 8)

  const scoreAngle = (deg: number): number => {
    const rad = (deg * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    const rowCount = th - my * 2
    const sums = new Float64Array(rowCount)
    let total = 0
    for (let ry = 0; ry < rowCount; ry++) {
      const y = my + ry
      const dy = y - cy
      let rowSum = 0
      for (let x = mx; x < tw - mx; x += 1) {
        const dx = x - cx
        // Inverse mapping for CCW rotation by `deg` in screen coords (y down)
        const sx = Math.round(cx + dx * cos - dy * sin)
        const sy = Math.round(cy + dx * sin + dy * cos)
        if (sx >= 0 && sx < tw && sy >= 0 && sy < th) {
          rowSum += edges[sy * tw + sx]
        }
      }
      sums[ry] = rowSum
      total += rowSum
    }
    const mean = total / rowCount
    let variance = 0
    for (let i = 0; i < rowCount; i++) {
      const diff = sums[i] - mean
      variance += diff * diff
    }
    return variance / rowCount
  }

  let bestAngle = 0
  let bestScore = -1
  for (let a = -32; a <= 32; a += 2) {
    const s = scoreAngle(a)
    if (s > bestScore) {
      bestScore = s
      bestAngle = a
    }
  }

  let fineAngle = bestAngle
  for (const delta of [-1.5, -1.0, -0.5, 0.5, 1.0, 1.5]) {
    const a = bestAngle + delta
    const s = scoreAngle(a)
    if (s > bestScore) {
      bestScore = s
      fineAngle = a
    }
  }

  return Math.abs(fineAngle) < 0.75 ? 0 : fineAngle
}

export interface ParsedNutritionLabel {
  calories?: number
  protein_g?: number
  carbs_g?: number
  fat_g?: number
  serving_g?: number
  basis: 'per_100g' | 'per_serving' | 'unknown'
  rawText: string
  confidence: 'high' | 'medium' | 'low'
}

export interface NutritionOcrAdapter {
  name: string
  extractText(image: File | Blob): Promise<string>
}

export interface OcrProgressUpdate {
  status: string
  progress: number // 0..1
}

export interface OcrExtractionOptions {
  customAdapter?: NutritionOcrAdapter
  onProgress?: (update: OcrProgressUpdate) => void
  tesseractLoader?: () => Promise<{ createWorker: (...args: any[]) => Promise<any> }>
  initTimeoutMs?: number
  recognizeTimeoutMs?: number
}

const DEFAULT_INIT_TIMEOUT_MS = 20000
const DEFAULT_RECOGNIZE_TIMEOUT_MS = 30000

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

export interface OcrExtractionResult {
  text: string
  engine: string
  supported: boolean
  error?: string
}

function parseNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const normalized = raw.replace(',', '.')
  const val = parseFloat(normalized)
  return isNaN(val) || val < 0 ? undefined : Math.round(val * 10) / 10
}

const NEXT_LABEL_RE =
  /^\s*(?:energy|energv|enerqv|calories|fat|tat|pat|total\s+fat|of\s+which|saturates|carbohydrates?|carbohvdrates?|carbohydates?|carbs?|sugars?|polyols?|fibre|fiber|protein|votein|proten|proteln|pr0tein|potein|fratein|salt|sodium|vitamin)/i

function normalizeMacroValue(
  val: number | undefined,
  isPer100g: boolean,
  hasExplicitUnit: boolean
): number | undefined {
  if (val === undefined || isNaN(val) || val < 0) return undefined
  if (!isPer100g) return val <= 250 ? Math.round(val * 10) / 10 : undefined

  // Per 100g macro sanity guard: no macro can exceed 100g per 100g.
  if (val <= 100) return Math.round(val * 10) / 10

  // Recover vertical table border "|" merged as leading "1" (e.g. "115g" -> 15, "129g" -> 29)
  if (hasExplicitUnit && val > 100 && val < 200) {
    return Math.round((val - 100) * 10) / 10
  }

  // Recover common OCR "g" misread as trailing "9", "0", or "6" (e.g. "159" -> 15, "299" -> 29, "290" -> 29)
  if (!hasExplicitUnit && Number.isInteger(val) && val > 100 && val < 1000) {
    const last = val % 10
    if (last === 9 || last === 0 || last === 6) {
      const recovered = Math.floor(val / 10)
      if (recovered >= 0 && recovered <= 100) {
        return recovered
      }
    }
  }
  return undefined
}

function extractMacroFromTail(tail: string, isPer100g: boolean): number | undefined {
  // Priority 1a: If the very first number on the row is a 3-digit macro > 100 ending in
  // 9/0/6 (e.g. "Fat 159 60g", "Carbohydrate 299 119"), treat it as the first column
  // with OCR misreading "g" as a digit — never jump past it to column 2!
  if (isPer100g) {
    const firstMerged = tail.match(/^[^0-9\n]{0,18}(\d{3})(?!\s*(?:kcal|kj))\b/i)
    if (firstMerged) {
      const rawVal = parseNumber(firstMerged[1])
      if (rawVal !== undefined && rawVal > 100) {
        const recovered = normalizeMacroValue(rawVal, true, false)
        if (recovered !== undefined) return recovered
      }
    }
  }

  // Priority 1b: explicit "g" unit on same row (skipping stray border/noise tokens
  // like "5 7" in "votein 5 7 37g 15g" -> 37)
  const withUnitMatch = tail.match(/^[^\n]{0,28}?(\d+(?:\.\d+)?)\s*g\b/i)
  if (withUnitMatch) {
    const candidate = normalizeMacroValue(parseNumber(withUnitMatch[1]), isPer100g, true)
    if (candidate !== undefined) return candidate
  }

  // Priority 2: unitless first number on the same row
  const unitlessMatch = tail.match(/^[^0-9\n]{0,20}(\d+(?:\.\d+)?)\b/)
  if (unitlessMatch) {
    const candidate = normalizeMacroValue(parseNumber(unitlessMatch[1]), isPer100g, false)
    if (candidate !== undefined) return candidate
  }

  return undefined
}

function extractMacroGrams(
  cleanedText: string,
  labelPattern: string,
  isPer100g: boolean
): number | undefined {
  const lines = cleanedText.split('\n')
  const labelRe = new RegExp(`(?:${labelPattern})`, 'i')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const match = labelRe.exec(line)
    if (!match) continue

    const tail = line.slice(match.index + match[0].length)
    const fromSameLine = extractMacroFromTail(tail, isPer100g)
    if (fromSameLine !== undefined) return fromSameLine

    // Priority 3: if label line has no digits at all, check the next line (unless it starts another nutrient)
    if (!/\d/.test(tail) && i + 1 < lines.length && !NEXT_LABEL_RE.test(lines[i + 1])) {
      const fromNext = extractMacroFromTail(lines[i + 1], isPer100g)
      if (fromNext !== undefined) return fromNext
    }
  }

  return undefined
}

/**
 * Parses raw OCR or pasted text from a UK/EU or US nutrition facts label.
 */
export function parseNutritionLabelText(rawText: string): ParsedNutritionLabel {
  // Detect serving size BEFORE stripping parentheses
  const preNorm = (rawText || '')
    .replace(/\r\n?/g, '\n')
    .replace(/(\d)\s*([.,])\s*(\d)/g, '$1.$3')

  let serving_g: number | undefined
  const servingMatch =
    preNorm.match(/serving\s*size[^(\n]{0,30}\(\s*(\d+(?:\.\d+)?)\s*(?:g|ml)\s*\)/i) ||
    preNorm.match(/serving\s*size[^0-9\n]{0,15}(\d+(?:\.\d+)?)\s*(?:g|ml)/i) ||
    preNorm.match(/per\s*serving\s*\(\s*(\d+(?:\.\d+)?)\s*(?:g|ml)\s*\)/i) ||
    preNorm.match(/per\s*(\d+(?:\.\d+)?)\s*g\s*(?:serving|portion)/i)
  if (servingMatch) {
    const val = parseNumber(servingMatch[1])
    if (val && val > 0) serving_g = val
  }

  // Preserve line breaks so row-level matching never bleeds across table columns
  const cleaned = preNorm
    .replace(/kca[1lI|!]|keal|kcar|keai/gi, 'kcal')
    .replace(/energv|enerqv|enerqy/gi, 'energy')
    .replace(/[\[\]{}|~"`'()]/g, ' ')
    // OCR often misreads trailing unit "g" as "q" or "¢" right after a digit
    .replace(/(\d)\s*[q¢](?=\s|$)/g, '$1g')
    .replace(/(\d)\s*([.,])\s*(\d)/g, '$1.$3')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')

  if (!cleaned) {
    return { basis: 'unknown', rawText: rawText || '', confidence: 'low' }
  }

  const lower = cleaned.toLowerCase()

  // Basis detection
  let basis: ParsedNutritionLabel['basis'] = 'unknown'
  if (/per\s*100\s*(?:g|ml)\b/.test(lower) || /\b100\s*(?:g|ml)\b/.test(lower)) {
    basis = 'per_100g'
  }
  if (/per\s*serving\b/.test(lower) || /serving\s*size\b/.test(lower)) {
    if (basis === 'unknown') basis = 'per_serving'
  }
  const preferPer100g = basis === 'per_100g' || basis === 'unknown'

  // Calories: prefer explicit kcal / Energy kcal row; never pick kJ numbers!
  let calories: number | undefined
  const energyKcalRow = cleaned.match(
    /\benergy\s+kcal\b[^0-9\n]{0,12}(\d{2,4}(?:\.\d+)?)/i
  )
  const kcalUnitMatch = cleaned.match(/\b(\d{2,4}(?:\.\d+)?)\s*kcal\b/i)
  const usCaloriesMatch = cleaned.match(/\bcalories\s*[:\-]?\s*(\d{2,4}(?:\.\d+)?)/i)
  const kjSlashKcalMatch = cleaned.match(
    /\benergy\b[^0-9\n]{0,20}\d+\s*kj\s*[/]\s*(\d{2,4}(?:\.\d+)?)/i
  )

  const kcalCandidate =
    parseNumber(energyKcalRow?.[1]) ??
    parseNumber(kcalUnitMatch?.[1]) ??
    parseNumber(usCaloriesMatch?.[1]) ??
    parseNumber(kjSlashKcalMatch?.[1])

  if (kcalCandidate !== undefined && kcalCandidate >= 0 && kcalCandidate <= 950) {
    calories = Math.round(kcalCandidate)
  } else {
    const kjMatch = cleaned.match(/\b(\d{3,4}(?:\.\d+)?)\s*kj\b/i)
    if (kjMatch) {
      const kj = parseNumber(kjMatch[1])
      if (kj !== undefined && kj > 0) {
        const converted = Math.round(kj / 4.184)
        if (converted >= 0 && converted <= 950) calories = converted
      }
    }
  }

  // Tolerant macro extraction against UK/EU border & OCR typo noise
  const protein_g = extractMacroGrams(
    cleaned,
    '\\b(?:protein|votein|proten|proteln|pr0tein|potein|fratein)\\b',
    preferPer100g
  )
  const carbs_g = extractMacroGrams(
    cleaned,
    '\\b(?:total\\s+carbohydrates?|carbohydrates?|carbohvdrates?|carbohydates?|carbs?)\\b',
    preferPer100g
  )
  const fat_g = extractMacroGrams(
    cleaned,
    '\\b(?:total\\s+fat|fat|tat|pat)\\b',
    preferPer100g
  )

  const foundOtherMacros = (carbs_g !== undefined ? 1 : 0) + (fat_g !== undefined ? 1 : 0)
  let confidence: ParsedNutritionLabel['confidence'] = 'low'
  if (calories !== undefined && protein_g !== undefined && foundOtherMacros >= 1) {
    confidence = 'high'
  } else if (calories !== undefined || protein_g !== undefined) {
    confidence = 'medium'
  }

  return {
    calories,
    protein_g,
    carbs_g,
    fat_g,
    serving_g,
    basis,
    rawText,
    confidence,
  }
}

function getConfiguredOcrEndpoint(): string | null {
  if (typeof window !== 'undefined') {
    try {
      const local = window.localStorage.getItem(OCR_ENDPOINT_STORAGE_KEY)
      if (local && local.trim()) return local.trim()
    } catch {
      // Ignore storage access errors
    }
  }
  const envUrl = process.env.NEXT_PUBLIC_NUTRITION_OCR_URL
  return envUrl && envUrl.trim() ? envUrl.trim() : null
}

/**
 * Downscales high-resolution mobile camera images (e.g. 12–50MP) to max 1600px
 * before running WASM OCR so Android WebView stays responsive and avoids OOM.
 */
async function prepareImageForOcr(image: File | Blob): Promise<string | File | Blob> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    typeof FileReader === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return image
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result)
        else reject(new Error('Failed to read image'))
      }
      reader.onerror = () => reject(new Error('Image read error'))
      reader.readAsDataURL(image)
    })

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image decode error'))
      el.src = dataUrl
    })

    const { width, height } = img
    if (!width || !height) {
      return dataUrl
    }

    const scale =
      width > OCR_MAX_DIM || height > OCR_MAX_DIM
        ? Math.min(OCR_MAX_DIM / width, OCR_MAX_DIM / height)
        : 1
    const targetW = Math.max(1, Math.round(width * scale))
    const targetH = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl

    ctx.drawImage(img, 0, 0, targetW, targetH)
    const rawData = ctx.getImageData(0, 0, targetW, targetH)
    const skewDeg = estimateSkewAngle(rawData.data, targetW, targetH)

    // Deskew onto a white-filled canvas when significant tilt is detected (e.g. handheld shots)
    if (Math.abs(skewDeg) >= 0.75) {
      const rad = (skewDeg * Math.PI) / 180
      const cos = Math.abs(Math.cos(rad))
      const sin = Math.abs(Math.sin(rad))
      const rotW = Math.round(targetW * cos + targetH * sin)
      const rotH = Math.round(targetW * sin + targetH * cos)

      const rotCanvas = document.createElement('canvas')
      rotCanvas.width = rotW
      rotCanvas.height = rotH
      const rotCtx = rotCanvas.getContext('2d')
      if (rotCtx) {
        rotCtx.fillStyle = '#FFFFFF'
        rotCtx.fillRect(0, 0, rotW, rotH)
        rotCtx.translate(rotW / 2, rotH / 2)
        rotCtx.rotate(-rad)
        rotCtx.drawImage(canvas, -targetW / 2, -targetH / 2)
        const rotData = rotCtx.getImageData(0, 0, rotW, rotH)
        preprocessRgbaForOcr(rotData.data, rotW, rotH)
        rotCtx.putImageData(rotData, 0, 0)
        return rotCanvas.toDataURL('image/png')
      }
    }

    preprocessRgbaForOcr(rawData.data, targetW, targetH)
    ctx.putImageData(rawData, 0, 0)
    return canvas.toDataURL('image/png')
  } catch {
    return image
  }
}

function isCustomAdapter(
  arg: NutritionOcrAdapter | OcrExtractionOptions | undefined
): arg is NutritionOcrAdapter {
  return Boolean(arg && typeof (arg as NutritionOcrAdapter).extractText === 'function')
}

/**
 * Extracts text from a nutrition label image using a pluggable adapter:
 * 1) Explicit customAdapter if passed
 * 2) Configured OCR HTTP endpoint (localStorage or env)
 * 3) Client-side offline tesseract.js (bundled local worker/core/traineddata)
 */
export async function extractTextWithBrowserOcr(
  image: File | Blob,
  optionsOrAdapter?: NutritionOcrAdapter | OcrExtractionOptions
): Promise<OcrExtractionResult> {
  const options: OcrExtractionOptions = isCustomAdapter(optionsOrAdapter)
    ? { customAdapter: optionsOrAdapter }
    : optionsOrAdapter ?? {}

  if (options.customAdapter) {
    try {
      const text = await options.customAdapter.extractText(image)
      return { text: text || '', engine: options.customAdapter.name, supported: true }
    } catch (err) {
      return {
        text: '',
        engine: options.customAdapter.name,
        supported: false,
        error: err instanceof Error ? err.message : 'Custom OCR adapter failed',
      }
    }
  }

  const endpoint = getConfiguredOcrEndpoint()
  if (endpoint) {
    try {
      options.onProgress?.({ status: 'uploading image', progress: 0.25 })
      const formData = new FormData()
      formData.append('image', image)
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10000)
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      })
      clearTimeout(timer)
      if (res.ok) {
        const data = (await res.json()) as { text?: string }
        if (typeof data?.text === 'string') {
          options.onProgress?.({ status: 'done', progress: 1 })
          return { text: data.text, engine: 'remote-ocr', supported: true }
        }
      }
    } catch {
      // Fall through to offline tesseract.js
    }
  }

  // Default fallback: offline tesseract.js loaded dynamically (SSR & static-export safe)
  let worker: {
    setParameters?: (params: Record<string, string>) => Promise<unknown>
    recognize: (src: unknown, opts?: Record<string, unknown>) => Promise<{ data?: { text?: string } }>
    terminate: () => Promise<unknown>
  } | null = null
  let aborted = false
  let rejectWorkerError: ((err: Error) => void) | null = null
  const workerErrorPromise = new Promise<never>((_resolve, reject) => {
    rejectWorkerError = reject
  })
  // Prevent unhandled rejection if workerErrorPromise fires after race completes
  workerErrorPromise.catch(() => {})

  const initTimeoutMs = options.initTimeoutMs ?? DEFAULT_INIT_TIMEOUT_MS
  const recognizeTimeoutMs = options.recognizeTimeoutMs ?? DEFAULT_RECOGNIZE_TIMEOUT_MS

  try {
    options.onProgress?.({ status: 'loading OCR engine', progress: 0.05 })
    const tesseract = options.tesseractLoader
      ? await options.tesseractLoader()
      : await import('tesseract.js')

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : ''
    const workerPath = `${origin}/tesseract/worker.min.js`
    const corePath = `${origin}/tesseract/`
    const langPath = `${origin}/tesseract`

    const rawCreatePromise = tesseract.createWorker('eng', 1, {
      workerPath,
      corePath,
      langPath,
      workerBlobURL: false,
      gzip: false,
      cacheMethod: 'none',
      errorHandler: (err: unknown) => {
        const msg =
          err instanceof Error ? err.message : String(err || 'Unknown OCR worker error')
        console.error('[NutritionOCR] Worker error:', err)
        rejectWorkerError?.(new Error(msg))
      },
      logger: (m: { status?: string; progress?: number }) => {
        console.info('[NutritionOCR]', m?.status, m?.progress)
        if (options.onProgress && typeof m?.progress === 'number') {
          options.onProgress({
            status: m.status || 'recognizing text',
            progress: Math.max(0, Math.min(1, m.progress)),
          })
        }
      },
    })

    // Ensure late-resolving worker after timeout/error is still terminated
    rawCreatePromise
      .then((lateWorker) => {
        if (aborted && lateWorker && typeof lateWorker.terminate === 'function') {
          lateWorker.terminate().catch(() => {})
        }
      })
      .catch(() => {})

    worker = await withTimeout(
      Promise.race([rawCreatePromise, workerErrorPromise]),
      initTimeoutMs,
      'Offline OCR timed out while loading (20s). Please enter values manually or retry.'
    )

    if (!worker) {
      return {
        text: '',
        engine: 'tesseract.js',
        supported: false,
        error: 'Failed to initialize OCR worker.',
      }
    }

    if (typeof worker.setParameters === 'function') {
      await worker.setParameters({ tessedit_pageseg_mode: OCR_PSM_MODE })
    }

    const prepared = await prepareImageForOcr(image)
    const recognizeOpts = OCR_ROTATE_AUTO ? { rotateAuto: true } : undefined
    const result = await withTimeout(
      Promise.race([
        recognizeOpts ? worker.recognize(prepared, recognizeOpts) : worker.recognize(prepared),
        workerErrorPromise,
      ]),
      recognizeTimeoutMs,
      'Offline OCR timed out while reading the image (30s). Try a closer, clearer photo.'
    )

    let combinedText = result?.data?.text ?? ''

    // Dual-pass fallback: if primary PSM 6 found fewer than 3 of the 4 core macros,
    // run a second fast recognize pass with PSM 4 (SINGLE_COLUMN) on the same worker
    // and append it so pass-1 matches are preserved and missing fields are filled.
    const pass1Parsed = parseNutritionLabelText(combinedText)
    const pass1Count = [
      pass1Parsed.calories,
      pass1Parsed.fat_g,
      pass1Parsed.carbs_g,
      pass1Parsed.protein_g,
    ].filter((v) => v !== undefined).length

    if (
      pass1Count < 3 &&
      typeof worker.setParameters === 'function' &&
      OCR_FALLBACK_PSM_MODE !== OCR_PSM_MODE
    ) {
      try {
        options.onProgress?.({ status: 'refining table read', progress: 0.9 })
        await worker.setParameters({ tessedit_pageseg_mode: OCR_FALLBACK_PSM_MODE })
        const pass2 = await withTimeout(
          Promise.race([
            recognizeOpts ? worker.recognize(prepared, recognizeOpts) : worker.recognize(prepared),
            workerErrorPromise,
          ]),
          recognizeTimeoutMs,
          'Offline OCR timed out during second pass.'
        )
        const pass2Text = pass2?.data?.text ?? ''
        if (pass2Text.trim()) {
          combinedText = combinedText.trim()
            ? `${combinedText.trim()}\n${pass2Text.trim()}`
            : pass2Text.trim()
        }
      } catch {
        // Keep pass-1 text cleanly if second pass times out or fails
      }
    }

    return {
      text: combinedText,
      engine: 'tesseract.js',
      supported: true,
    }
  } catch (err) {
    aborted = true
    console.error('[NutritionOCR] Failed:', err)
    return {
      text: '',
      engine: 'tesseract.js',
      supported: false,
      error: err instanceof Error ? err.message : 'Offline OCR failed to read this image.',
    }
  } finally {
    if (worker) {
      try {
        await worker.terminate()
      } catch {
        // Ignore terminate errors
      }
    }
  }
}
