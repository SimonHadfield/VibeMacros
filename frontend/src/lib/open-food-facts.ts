// =============================================================================
// lib/open-food-facts.ts — Open Food Facts API & Nutrition Normalizer
// VibeMacros V2
//
// Fetches packaged foods & barcodes from the open-source Open Food Facts database.
// Normalizes all nutritional values to per-100g standard storage units.
// =============================================================================

export interface ExternalFoodItem {
  name: string
  product_name?: string
  brand?: string
  calories_per_100g: number
  calories?: number
  protein_per_100g: number
  protein?: number
  carbs_per_100g: number
  carbs?: number
  fat_per_100g: number
  fat?: number
  fibre_per_100g?: number
  fiber?: number
  default_serving_g?: number
  serving_size?: number
  serving_label?: string
  barcode?: string
  source: 'open_food_facts'
}

// Mirror domains to ensure high availability
const OFF_BASE_URLS = [
  'https://world.openfoodfacts.net',
  'https://world.openfoodfacts.org',
]

const USER_AGENT = 'VibeMacros/2.1 (contact@vibemacros.org)'

/**
 * Safely parse a nutrient value that could be a string, number, or undefined.
 */
export function parseNutrientValue(val: unknown): number {
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : Math.max(0, val)
  }
  if (typeof val === 'string') {
    const parsed = parseFloat(val.replace(',', '.'))
    return isNaN(parsed) ? 0 : Math.max(0, parsed)
  }
  return 0
}

/**
 * Clamps macro values to valid physical range: 0 <= macro <= 100g per 100g.
 */
export function clampMacro(val: number): number {
  if (isNaN(val) || val < 0) return 0
  if (val > 100) return 100
  return val
}

/**
 * Clamps calorie values to valid physical range: 0 <= calories <= 900 kcal per 100g.
 */
export function clampCalories(val: number): number {
  if (isNaN(val) || val < 0) return 0
  if (val > 900) return 900
  return val
}

/**
 * Extracts a macronutrient value per 100g following the fallback hierarchy:
 * 1. nutriments[`${key}_100g`]
 * 2. nutriments[`${key}_prepared_100g`]
 * 3. nutriments[`${key}_value`] (or bare key)
 * 4. Per-serving scaling: (nutriments[`${key}_prepared_serving`] / servingQuantity) * 100
 * 5. 0
 * Clamps result to [0, 100].
 */
export function extractMacroValue(
  nutriments: Record<string, unknown>,
  macroKey: string,
  servingQuantity?: number
): number {
  const keysToCheck = macroKey === 'fiber' ? ['fiber', 'fibre'] : [macroKey]

  // Priority 1: ${K}_100g
  for (const k of keysToCheck) {
    const val = parseNutrientValue(nutriments[`${k}_100g`])
    if (val > 0) return clampMacro(val)
  }

  // Priority 2: ${K}_prepared_100g
  for (const k of keysToCheck) {
    const val = parseNutrientValue(nutriments[`${k}_prepared_100g`])
    if (val > 0) return clampMacro(val)
  }

  // Priority 3: ${K}_value or bare key ${K}
  for (const k of keysToCheck) {
    const val = parseNutrientValue(nutriments[`${k}_value`] ?? nutriments[k])
    if (val > 0) return clampMacro(val)
  }

  // Priority 4: Per-serving scaling: (nutriments[${K}_prepared_serving] / servingQuantity) * 100
  if (servingQuantity && servingQuantity > 0) {
    for (const k of keysToCheck) {
      const valServing = parseNutrientValue(
        nutriments[`${k}_prepared_serving`] ?? nutriments[`${k}_serving`]
      )
      if (valServing > 0) {
        return clampMacro((valServing / servingQuantity) * 100)
      }
    }
  }

  // Priority 5: 0
  return 0
}

/**
 * Extracts energy in kcal following the fallback hierarchy:
 * Priority 1: nutriments['energy-kcal_100g']
 * Priority 2: nutriments['energy-kcal_prepared_100g']
 * Priority 3: nutriments['energy-kcal_value'] (or bare energy-kcal)
 * Priority 4: Convert nutriments['energy-kj_100g'] or nutriments['energy-kj_prepared_100g'] divided by 4.184
 * Priority 5: Derive from per-serving: (nutriments['energy-kcal_prepared_serving'] / servingQuantity) * 100
 */
export function extractEnergyKcal(
  nutriments: Record<string, unknown>,
  servingQuantity?: number
): number {
  // Priority 1: energy-kcal_100g
  const p1 = parseNutrientValue(nutriments['energy-kcal_100g'])
  if (p1 > 0) return p1

  // Priority 2: energy-kcal_prepared_100g
  const p2 = parseNutrientValue(nutriments['energy-kcal_prepared_100g'])
  if (p2 > 0) return p2

  // Priority 3: energy-kcal_value (or bare energy-kcal)
  const p3 = parseNutrientValue(nutriments['energy-kcal_value'] ?? nutriments['energy-kcal'])
  if (p3 > 0) return p3

  // Priority 4: Convert energy-kj_100g or energy-kj_prepared_100g divided by 4.184
  const kj = parseNutrientValue(
    nutriments['energy-kj_100g'] ??
    nutriments['energy-kj_prepared_100g'] ??
    nutriments['energy_100g'] ??
    nutriments['energy_prepared_100g'] ??
    nutriments['energy']
  )
  if (kj > 0) return kj / 4.184

  // Priority 5: Derive from per-serving: (energy-kcal_prepared_serving / servingQuantity) * 100
  if (servingQuantity && servingQuantity > 0) {
    const prepServing = parseNutrientValue(
      nutriments['energy-kcal_prepared_serving'] ?? nutriments['energy-kcal_serving']
    )
    if (prepServing > 0) {
      return (prepServing / servingQuantity) * 100
    }
  }

  return 0
}

/**
 * Extract serving size in grams from Open Food Facts serving strings or quantity.
 * Examples: "30g", "1 bar (45 g)", "250 ml", "1 scoop (32g)"
 */
export function parseServingGrams(
  servingQuantity: unknown,
  servingSizeStr: unknown
): { grams: number; label?: string } {
  // If numeric serving_quantity is given
  const numQuantity = parseNutrientValue(servingQuantity)
  let grams = numQuantity > 0 && numQuantity <= 5000 ? Math.round(numQuantity) : 100
  let label: string | undefined

  if (typeof servingSizeStr === 'string' && servingSizeStr.trim()) {
    label = servingSizeStr.trim()

    // If serving_quantity was missing, try parsing grams from string e.g. "45g" or "(45 g)"
    if (grams === 100) {
      const match = servingSizeStr.match(/(\d+(?:[.,]\d+)?)\s*(?:g|ml|gram)/i)
      if (match) {
        const parsed = parseFloat(match[1].replace(',', '.'))
        if (!isNaN(parsed) && parsed > 0 && parsed <= 5000) {
          grams = Math.round(parsed)
        }
      }
    }
  }

  return { grams, label }
}

export interface NormalizeOptions {
  clampToPhysicalLimits?: boolean
}

/**
 * Normalizes raw Open Food Facts product JSON to a clean ExternalFoodItem.
 */
export function normalizeOffProduct(raw: any, options?: NormalizeOptions): ExternalFoodItem | null {
  if (!raw || typeof raw !== 'object') return null

  const name = (raw.product_name || raw.product_name_en || raw.generic_name || '').trim()
  if (!name) return null

  const brand = (raw.brands || raw.brand_owner || '').trim() || undefined
  const code = raw.code ? String(raw.code).trim() : undefined
  const nutriments = raw.nutriments || {}

  const { grams: defaultServingG, label: servingLabel } = parseServingGrams(
    raw.serving_quantity,
    raw.serving_size
  )

  const rawServingQty = parseNutrientValue(raw.serving_quantity ?? raw.product?.serving_quantity)
  const servingQuantity = rawServingQty > 0 ? rawServingQty : (defaultServingG > 0 ? defaultServingG : undefined)

  // Protein
  let protein = extractMacroValue(nutriments, 'proteins', servingQuantity)

  // Carbs
  let carbs = extractMacroValue(nutriments, 'carbohydrates', servingQuantity)

  // Fat
  let fat = extractMacroValue(nutriments, 'fat', servingQuantity)

  // Fibre
  const fibreRaw = extractMacroValue(nutriments, 'fiber', servingQuantity)
  const fibre = fibreRaw > 0 ? Math.round(fibreRaw * 10) / 10 : undefined

  // Calories: robust fallback hierarchy
  let calories = extractEnergyKcal(nutriments, servingQuantity)

  if (calories === 0) {
    // Estimate from macros if calories are 0 but macros are present (4-4-9 rule)
    calories = Math.round(protein * 4 + carbs * 4 + fat * 9)
  }

  // Physical bounds & conservation law enforcement when requested
  if (options?.clampToPhysicalLimits) {
    calories = clampCalories(calories)
    const sum = protein + carbs + fat
    if (sum > 105) {
      const scale = 100 / sum
      protein = Math.round(protein * scale * 10) / 10
      carbs = Math.round(carbs * scale * 10) / 10
      fat = Math.round(fat * scale * 10) / 10
    }
  }

  const finalCalories = Math.round(calories * 10) / 10
  const finalProtein = Math.round(protein * 10) / 10
  const finalCarbs = Math.round(carbs * 10) / 10
  const finalFat = Math.round(fat * 10) / 10

  return {
    name,
    product_name:      name,
    brand,
    calories_per_100g: finalCalories,
    calories:          finalCalories,
    protein_per_100g:  finalProtein,
    protein:           finalProtein,
    carbs_per_100g:    finalCarbs,
    carbs:             finalCarbs,
    fat_per_100g:      finalFat,
    fat:               finalFat,
    fibre_per_100g:    fibre,
    fiber:             fibre,
    default_serving_g: defaultServingG,
    serving_size:      defaultServingG,
    serving_label:     servingLabel,
    barcode:           code,
    source:            'open_food_facts',
  }
}

/**
 * Convenient alias for normalizeOffProduct
 */
export const normalizeFoodItem = normalizeOffProduct

/**
 * Fetch a single product by barcode from Open Food Facts.
 * Checks mirror domains in sequence.
 */
export async function fetchProductByBarcode(
  barcode: string,
  fetchImpl: typeof fetch = fetch
): Promise<ExternalFoodItem | null> {
  const cleanBarcode = barcode.trim()
  if (!cleanBarcode || !/^\d{4,18}$/.test(cleanBarcode)) {
    return null
  }

  for (const baseUrl of OFF_BASE_URLS) {
    try {
      const url = `${baseUrl}/api/v2/product/${cleanBarcode}.json`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 6000)

      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      })
      clearTimeout(timeoutId)

      if (!res.ok) continue

      const data = await res.json()
      if (data && (data.status === 1 || data.status_verbose === 'product found') && data.product) {
        const item = normalizeOffProduct(data.product)
        if (item) {
          // Ensure barcode is preserved from query
          item.barcode = cleanBarcode
          return item
        }
      }
    } catch {
      // Continue to next mirror on network/timeout error
    }
  }

  return null
}

/**
 * Search Open Food Facts for packaged goods matching search terms.
 */
export async function searchOpenFoodFacts(
  query: string,
  limit: number = 15,
  fetchImpl: typeof fetch = fetch
): Promise<ExternalFoodItem[]> {
  const trimmed = query.trim()
  if (!trimmed || trimmed.length < 2) return []

  for (const baseUrl of OFF_BASE_URLS) {
    try {
      const url = `${baseUrl}/api/v2/search?search_terms=${encodeURIComponent(
        trimmed
      )}&fields=code,product_name,brands,nutriments,serving_size,serving_quantity&page_size=${limit}`

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 7000)

      const res = await fetchImpl(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      })
      clearTimeout(timeoutId)

      if (!res.ok) continue

      const data = await res.json()
      if (data && Array.isArray(data.products)) {
        const results: ExternalFoodItem[] = []
        for (const p of data.products) {
          const item = normalizeOffProduct(p)
          if (item) results.push(item)
        }
        if (results.length > 0) return results
      }
    } catch {
      // Continue to next mirror on error
    }
  }

  return []
}

/**
 * Open Food Facts client and parsing toolkit namespace export
 */
export const openFoodFacts = {
  parseNutrientValue,
  clampMacro,
  clampCalories,
  extractMacroValue,
  extractEnergyKcal,
  parseServingGrams,
  normalizeOffProduct,
  normalizeFoodItem,
  fetchProductByBarcode,
  searchOpenFoodFacts,
}


