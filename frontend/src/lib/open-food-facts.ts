// =============================================================================
// lib/open-food-facts.ts — Open Food Facts API & Nutrition Normalizer
// VibeMacros V2
//
// Fetches packaged foods & barcodes from the open-source Open Food Facts database.
// Normalizes all nutritional values to per-100g standard storage units.
// =============================================================================

export interface ExternalFoodItem {
  name: string
  brand?: string
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  fibre_per_100g?: number
  default_serving_g?: number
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

/**
 * Normalizes raw Open Food Facts product JSON to a clean ExternalFoodItem.
 */
export function normalizeOffProduct(raw: any): ExternalFoodItem | null {
  if (!raw || typeof raw !== 'object') return null

  const name = (raw.product_name || raw.product_name_en || raw.generic_name || '').trim()
  if (!name) return null

  const brand = (raw.brands || raw.brand_owner || '').trim() || undefined
  const code = raw.code ? String(raw.code).trim() : undefined
  const nutriments = raw.nutriments || {}

  // Protein
  const protein = parseNutrientValue(
    nutriments['proteins_100g'] ?? nutriments['proteins'] ?? nutriments['proteins_value']
  )

  // Carbs
  const carbs = parseNutrientValue(
    nutriments['carbohydrates_100g'] ?? nutriments['carbohydrates'] ?? nutriments['carbohydrates_value']
  )

  // Fat
  const fat = parseNutrientValue(
    nutriments['fat_100g'] ?? nutriments['fat'] ?? nutriments['fat_value']
  )

  // Fibre
  const fibreRaw = parseNutrientValue(
    nutriments['fiber_100g'] ?? nutriments['fiber'] ?? nutriments['fiber_value']
  )
  const fibre = fibreRaw > 0 ? Math.round(fibreRaw * 10) / 10 : undefined

  // Calories: check energy-kcal_100g first, then energy-kcal, then convert from energy-kj (kJ / 4.184)
  let calories = parseNutrientValue(
    nutriments['energy-kcal_100g'] ??
    nutriments['energy-kcal'] ??
    nutriments['energy-kcal_value']
  )

  if (calories === 0) {
    const kj = parseNutrientValue(
      nutriments['energy_100g'] ??
      nutriments['energy-kj_100g'] ??
      nutriments['energy']
    )
    if (kj > 0) {
      calories = Math.round(kj / 4.184)
    } else {
      // Estimate from macros if calories are 0 but macros are present (4-4-9 rule)
      calories = Math.round(protein * 4 + carbs * 4 + fat * 9)
    }
  }

  const { grams: defaultServingG, label: servingLabel } = parseServingGrams(
    raw.serving_quantity,
    raw.serving_size
  )

  return {
    name,
    brand,
    calories_per_100g: Math.round(calories * 10) / 10,
    protein_per_100g:  Math.round(protein * 10) / 10,
    carbs_per_100g:    Math.round(carbs * 10) / 10,
    fat_per_100g:      Math.round(fat * 10) / 10,
    fibre_per_100g:    fibre,
    default_serving_g: defaultServingG,
    serving_label:     servingLabel,
    barcode:           code,
    source:            'open_food_facts',
  }
}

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

