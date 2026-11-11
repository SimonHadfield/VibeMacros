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
 * Checks whether the product represents a reconstituted beverage powder mix.
 */
export function isReconstitutedBeverage(raw: any): boolean {
  if (!raw || typeof raw !== 'object') return false

  const prepFlag = String(raw.nutrition_data_prepared || '').toLowerCase()
  if (prepFlag === 'on' || prepFlag === '1' || prepFlag === 'true') return true

  const categories = [
    ...(Array.isArray(raw.categories_tags) ? raw.categories_tags : []),
    ...(Array.isArray(raw.categories_hierarchy) ? raw.categories_hierarchy : []),
    typeof raw.categories === 'string' ? raw.categories : '',
    typeof raw.category === 'string' ? raw.category : '',
    typeof raw.product_name === 'string' ? raw.product_name : '',
    typeof raw.generic_name === 'string' ? raw.generic_name : '',
  ]
    .join(' ')
    .toLowerCase()

  return (
    categories.includes('beverage-preparations') ||
    categories.includes('instant-chocolate-powders') ||
    categories.includes('cocoa-powder-for-beverages') ||
    categories.includes('instant-beverages') ||
    categories.includes('chocolate powder') ||
    categories.includes('drinking chocolate')
  )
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
  servingQuantity?: number,
  options?: { isReconstituted?: boolean }
): number {
  const keysToCheck = macroKey === 'fiber' ? ['fiber', 'fibre'] : [macroKey]

  // Priority 1: ${K}_100g (standard dry base per-100g)
  for (const k of keysToCheck) {
    const val = parseNutrientValue(nutriments[`${k}_100g`])
    if (val > 0) return clampMacro(val)
  }

  // Priority 1b: If reconstituted beverage, prioritize per-serving dry base over _prepared_100g
  // Standard dry serving: nutriments[`${k}_serving`]
  if (servingQuantity && servingQuantity > 0) {
    for (const k of keysToCheck) {
      const valDryServing = parseNutrientValue(nutriments[`${k}_serving`])
      if (valDryServing > 0) {
        return clampMacro((valDryServing / servingQuantity) * 100)
      }
    }
  }

  // Priority 2: ${K}_prepared_100g (only if NOT reconstituted beverage or no other dry indicator)
  if (!options?.isReconstituted) {
    for (const k of keysToCheck) {
      const val = parseNutrientValue(nutriments[`${k}_prepared_100g`])
      if (val > 0) return clampMacro(val)
    }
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

  // Priority 4b: Fallback to _prepared_100g if nothing else was found
  for (const k of keysToCheck) {
    const val = parseNutrientValue(nutriments[`${k}_prepared_100g`])
    if (val > 0) return clampMacro(val)
  }

  // Priority 5: 0
  return 0
}

/**
 * Extracts energy in kcal following the fallback hierarchy:
 * Priority 1: nutriments['energy-kcal_100g']
 * Priority 1b: If reconstituted beverage, prioritize dry per-serving over _prepared_100g
 * Priority 2: nutriments['energy-kcal_prepared_100g']
 * Priority 3: nutriments['energy-kcal_value'] (or bare energy-kcal)
 * Priority 4: Convert nutriments['energy-kj_100g'] or nutriments['energy-kj_prepared_100g'] divided by 4.184
 * Priority 5: Derive from per-serving: (nutriments['energy-kcal_prepared_serving'] / servingQuantity) * 100
 */
export function extractEnergyKcal(
  nutriments: Record<string, unknown>,
  servingQuantity?: number,
  options?: { isReconstituted?: boolean }
): number {
  // Priority 1: energy-kcal_100g
  const p1 = parseNutrientValue(nutriments['energy-kcal_100g'])
  if (p1 > 0) return p1

  // Priority 1b: If reconstituted beverage, prioritize dry per-serving
  if (servingQuantity && servingQuantity > 0) {
    const dryServing = parseNutrientValue(nutriments['energy-kcal_serving'])
    if (dryServing > 0) {
      return (dryServing / servingQuantity) * 100
    }
  }

  // Priority 2: energy-kcal_prepared_100g (only if not reconstituted)
  if (!options?.isReconstituted) {
    const p2 = parseNutrientValue(nutriments['energy-kcal_prepared_100g'])
    if (p2 > 0) return p2
  }

  // Priority 3: energy-kcal_value (or bare energy-kcal)
  const p3 = parseNutrientValue(nutriments['energy-kcal_value'] ?? nutriments['energy-kcal'])
  if (p3 > 0) return p3

  // Priority 4: Convert energy-kj_100g or energy-kj_prepared_100g divided by 4.184
  const kj = parseNutrientValue(
    nutriments['energy-kj_100g'] ??
    nutriments['energy_100g'] ??
    (!options?.isReconstituted ? (nutriments['energy-kj_prepared_100g'] ?? nutriments['energy_prepared_100g']) : undefined) ??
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

  // Priority 5b: Fallback to energy-kcal_prepared_100g
  const pPrepared = parseNutrientValue(nutriments['energy-kcal_prepared_100g'])
  if (pPrepared > 0) return pPrepared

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

  const isReconstituted = isReconstitutedBeverage(raw)

  // Protein
  let protein = extractMacroValue(nutriments, 'proteins', servingQuantity, { isReconstituted })

  // Carbs
  let carbs = extractMacroValue(nutriments, 'carbohydrates', servingQuantity, { isReconstituted })

  // Fat
  let fat = extractMacroValue(nutriments, 'fat', servingQuantity, { isReconstituted })

  // Fibre
  const fibreRaw = extractMacroValue(nutriments, 'fiber', servingQuantity, { isReconstituted })
  const fibre = fibreRaw > 0 ? Math.round(fibreRaw * 10) / 10 : undefined

  // Calories: robust fallback hierarchy
  let calories = extractEnergyKcal(nutriments, servingQuantity, { isReconstituted })

  // Sanity Guard Against Reconstituted Densities:
  // If energy-kcal > 600 per 100g or protein > 40g on a non-protein-supplement cocoa powder / dry mix,
  // fall back to per-serving calculation using the dry powder weight (deducting reconstituted liquid if necessary)
  const isProteinSupplement =
    (name + ' ' + (raw.categories || '') + ' ' + (raw.categories_tags?.join(' ') || '')).toLowerCase().includes('protein') &&
    !(name + ' ' + (raw.categories || '')).toLowerCase().includes('hot chocolate')

  const isCocoaOrPowder =
    isReconstituted ||
    (name + ' ' + (raw.categories || '') + ' ' + (raw.categories_tags?.join(' ') || '')).toLowerCase().includes('cocoa') ||
    (name + ' ' + (raw.categories || '') + ' ' + (raw.categories_tags?.join(' ') || '')).toLowerCase().includes('chocolate')

  if ((calories > 600 || protein > 40) && isCocoaOrPowder && !isProteinSupplement && servingQuantity && servingQuantity > 0) {
    const prepKcalServing = parseNutrientValue(nutriments['energy-kcal_prepared_serving'] ?? nutriments['energy-kcal_serving'])
    const prepProteinServing = parseNutrientValue(nutriments['proteins_prepared_serving'] ?? nutriments['proteins_serving'])
    const prepCarbsServing = parseNutrientValue(nutriments['carbohydrates_prepared_serving'] ?? nutriments['carbohydrates_serving'])
    const prepFatServing = parseNutrientValue(nutriments['fat_prepared_serving'] ?? nutriments['fat_serving'])

    // If prepared with milk (e.g. 200ml semi-skimmed milk contains ~95.2 kcal, 6.74g protein, 9.4g carbs, 3.4g fat)
    if (prepProteinServing >= 6.74 && prepKcalServing >= 95.2) {
      const dryKcal = Math.max(0, prepKcalServing - 95.2)
      const dryProtein = Math.max(0, prepProteinServing - 6.74)
      const dryCarbs = Math.max(0, prepCarbsServing - 9.4)
      const dryFat = Math.max(0, prepFatServing - 3.4)

      calories = (dryKcal / servingQuantity) * 100
      protein = (dryProtein / servingQuantity) * 100
      if (dryCarbs > 0) carbs = (dryCarbs / servingQuantity) * 100
      if (dryFat > 0) fat = (dryFat / servingQuantity) * 100
    } else if (prepKcalServing > 0) {
      calories = (prepKcalServing / servingQuantity) * 100
      protein = (prepProteinServing / servingQuantity) * 100
    }
  }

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
 * Country code normalization and domain/locale mapping for OFF
 */
export interface CountryOffConfig {
  baseUrl: string
  lc: string
  tag: string
}

export const COUNTRY_OFF_MAP: Record<string, CountryOffConfig> = {
  uk: { baseUrl: 'https://uk.openfoodfacts.org', lc: 'en', tag: 'en:united-kingdom' },
  gb: { baseUrl: 'https://uk.openfoodfacts.org', lc: 'en', tag: 'en:united-kingdom' },
  us: { baseUrl: 'https://us.openfoodfacts.org', lc: 'en', tag: 'en:united-states' },
  usa: { baseUrl: 'https://us.openfoodfacts.org', lc: 'en', tag: 'en:united-states' },
  ca: { baseUrl: 'https://ca.openfoodfacts.org', lc: 'en', tag: 'en:canada' },
  au: { baseUrl: 'https://world.openfoodfacts.org', lc: 'en', tag: 'en:australia' },
  de: { baseUrl: 'https://de.openfoodfacts.org', lc: 'de', tag: 'en:germany' },
  fr: { baseUrl: 'https://fr.openfoodfacts.org', lc: 'fr', tag: 'en:france' },
  es: { baseUrl: 'https://es.openfoodfacts.org', lc: 'es', tag: 'en:spain' },
  it: { baseUrl: 'https://it.openfoodfacts.org', lc: 'it', tag: 'en:italy' },
}

/**
 * Search Open Food Facts for packaged goods matching search terms.
 * Uses domain-prefixed endpoints (e.g. uk.openfoodfacts.org, us.openfoodfacts.org)
 * and sorts by popularity (unique_scans_n) to return local, high-relevance items.
 */
export async function searchOpenFoodFacts(
  query: string,
  limit: number = 20,
  countryOrFetch?: string | typeof fetch,
  fetchImpl?: typeof fetch
): Promise<ExternalFoodItem[]> {
  const trimmed = query.trim()
  if (!trimmed || trimmed.length < 2) return []

  let countryCode = 'uk'
  let actualFetch: typeof fetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch

  if (typeof countryOrFetch === 'string') {
    countryCode = countryOrFetch.toLowerCase().trim()
    if (fetchImpl) actualFetch = fetchImpl
  } else if (typeof countryOrFetch === 'function') {
    actualFetch = countryOrFetch
  }

  const offConfig: CountryOffConfig = COUNTRY_OFF_MAP[countryCode] || {
    baseUrl: 'https://world.openfoodfacts.org',
    lc: 'en',
    tag: '',
  }

  // Determine mirror bases: prioritized country domain first, then fallback world mirror
  const searchBases = [offConfig.baseUrl]
  if (offConfig.baseUrl !== 'https://world.openfoodfacts.org') {
    searchBases.push('https://world.openfoodfacts.org')
  }

  for (const baseUrl of searchBases) {
    try {
      const url = `${baseUrl}/cgi/search.pl?search_terms=${encodeURIComponent(
        trimmed
      )}&search_simple=1&action=process&json=1&page_size=${limit}&lc=${encodeURIComponent(
        offConfig.lc
      )}&sort_by=unique_scans_n`

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 7000)

      const res = await actualFetch(url, {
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
          // Filter out products where product_name or brands are completely missing
          const pName = (p.product_name || p.product_name_en || '').trim()
          const pBrand = (p.brands || '').trim()
          if (!pName) continue

          const item = normalizeOffProduct(p)
          if (item) {
            results.push(item)
          }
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


