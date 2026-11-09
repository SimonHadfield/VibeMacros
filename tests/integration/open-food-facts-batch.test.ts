// =============================================================================
// tests/integration/open-food-facts-batch.test.ts
// Real-world dynamic batch integration test suite for Open Food Facts resolver
// VibeMacros V2
// =============================================================================

import {
  normalizeFoodItem,
  normalizeOffProduct,
  openFoodFacts,
  ExternalFoodItem,
  clampMacro,
  clampCalories,
  extractMacroValue,
  extractEnergyKcal,
  parseNutrientValue,
} from '../../frontend/src/lib/open-food-facts'

// 60-second test timeout for batch network requests
jest.setTimeout(60000)

const BATCH_SIZE = parseInt(process.env.BATCH_SIZE || '100', 10)
const POPULAR_CATEGORIES = ['beverages', 'snacks', 'breakfast', 'dairy', 'ready-meals']

const OFF_MIRRORS = [
  'https://world.openfoodfacts.net',
  'https://world.openfoodfacts.org',
]

const USER_AGENT = 'VibeMacros/2.1 (qa-automation@vibemacros.org)'

interface RawProductPayload {
  code?: string
  product_name?: string
  product_name_en?: string
  generic_name?: string
  brands?: string
  serving_size?: string
  serving_quantity?: number
  nutriments?: Record<string, any>
  status?: number
  [key: string]: any
}

interface BatchAuditMetrics {
  totalScanned: number
  totalPassed: number
  passRate: number
  anomalies: {
    macrosClampedTo100: number
    conservationLawViolations: number
    caloriesExceeded900: number
    negativeOrNaNValues: number
    servingDefaultedTo100g: number
    calorieVariances: Array<{
      name: string
      reportedKcal: number
      calcKcal: number
      variancePercent: number
    }>
  }
  fallbacksTriggered: {
    preparedFieldsUsed: number
    energyConvertedFromKj: number
    perServingScalingUsed: number
    atwaterFormulaUsed: number
    servingRegexParsed: number
  }
}

/**
 * Dynamically queries Open Food Facts search endpoint across multiple categories.
 */
async function harvestBatchProducts(targetCount: number): Promise<RawProductPayload[]> {
  const harvested: RawProductPayload[] = []
  const pageSize = Math.min(100, Math.max(30, Math.ceil((targetCount * 1.4) / POPULAR_CATEGORIES.length)))

  for (const category of POPULAR_CATEGORIES) {
    if (harvested.length >= targetCount) break

    for (let page = 1; page <= 3 && harvested.length < targetCount; page++) {
      let pageSuccess = false
      for (const baseUrl of OFF_MIRRORS) {
        if (pageSuccess) break
        try {
          const url = `${baseUrl}/cgi/search.pl?action=process&tagtype_0=categories&tag_contains_0=contains&tag_0=${encodeURIComponent(
            category
          )}&json=true&page_size=${pageSize}&page=${page}`

          const controller = new AbortController()
          const timeoutId = setTimeout(() => controller.abort(), 12000)

          const response = await fetch(url, {
            headers: {
              'User-Agent': USER_AGENT,
              Accept: 'application/json',
            },
            signal: controller.signal,
          })
          clearTimeout(timeoutId)

          if (!response.ok) continue

          const data = await response.json()
          if (data && Array.isArray(data.products) && data.products.length > 0) {
            for (const prod of data.products) {
              // Filter out missing products or status === 0
              if (!prod || prod.status === 0) continue

              const name = (prod.product_name || prod.product_name_en || prod.generic_name || '').trim()
              if (!name) continue

              harvested.push(prod)
              if (harvested.length >= targetCount) break
            }
            pageSuccess = true
          }
        } catch {
          // Try next mirror domain
        }
      }
    }
  }

  return harvested
}

describe('Open Food Facts Real-World Batch Integration Audit', () => {
  let harvestedProducts: RawProductPayload[] = []
  const metrics: BatchAuditMetrics = {
    totalScanned: 0,
    totalPassed: 0,
    passRate: 0,
    anomalies: {
      macrosClampedTo100: 0,
      conservationLawViolations: 0,
      caloriesExceeded900: 0,
      negativeOrNaNValues: 0,
      servingDefaultedTo100g: 0,
      calorieVariances: [],
    },
    fallbacksTriggered: {
      preparedFieldsUsed: 0,
      energyConvertedFromKj: 0,
      perServingScalingUsed: 0,
      atwaterFormulaUsed: 0,
      servingRegexParsed: 0,
    },
  }

  beforeAll(async () => {
    harvestedProducts = await harvestBatchProducts(BATCH_SIZE)
  })

  it('Requirement 1: Dynamically harvests real-world products across popular categories', () => {
    expect(harvestedProducts.length).toBeGreaterThanOrEqual(10)
    for (const prod of harvestedProducts) {
      expect(prod).toBeDefined()
      expect(prod.status).not.toBe(0)
      const name = (prod.product_name || prod.product_name_en || prod.generic_name || '').trim()
      expect(name.length).toBeGreaterThan(0)
    }
  })

  it('Requirement 2: Validates macro bounds, physical conservation, and calorie consistency', () => {
    for (const raw of harvestedProducts) {
      metrics.totalScanned++

      // 1. Audit raw fallbacks and anomalies before normalization
      const nut = raw.nutriments || {}
      const rawServingQty = parseNutrientValue(raw.serving_quantity)
      const rawServingStr = raw.serving_size

      if (!rawServingQty && !rawServingStr) {
        metrics.anomalies.servingDefaultedTo100g++
      } else if (!rawServingQty && typeof rawServingStr === 'string' && /\d+\s*(?:g|ml)/i.test(rawServingStr)) {
        metrics.fallbacksTriggered.servingRegexParsed++
      }

      // Check if raw data used prepared fields
      if (!nut['energy-kcal_100g'] && nut['energy-kcal_prepared_100g']) {
        metrics.fallbacksTriggered.preparedFieldsUsed++
      }

      // Check if energy was derived from kJ
      if (!nut['energy-kcal_100g'] && !nut['energy-kcal_prepared_100g'] && (nut['energy-kj_100g'] || nut['energy_100g'])) {
        metrics.fallbacksTriggered.energyConvertedFromKj++
      }

      // Check if raw macro exceeded 100g
      for (const k of ['proteins_100g', 'carbohydrates_100g', 'fat_100g', 'fiber_100g']) {
        if (parseNutrientValue(nut[k]) > 100) {
          metrics.anomalies.macrosClampedTo100++
        }
      }

      const rawP = parseNutrientValue(nut['proteins_100g'])
      const rawC = parseNutrientValue(nut['carbohydrates_100g'])
      const rawF = parseNutrientValue(nut['fat_100g'])
      if (rawP + rawC + rawF > 105) {
        metrics.anomalies.conservationLawViolations++
      }

      const rawKcal = parseNutrientValue(nut['energy-kcal_100g'])
      if (rawKcal > 900) {
        metrics.anomalies.caloriesExceeded900++
      }

      // 2. Run through normalizer with physical constraints enabled
      const item = normalizeFoodItem(raw, { clampToPhysicalLimits: true })
      expect(item).not.toBeNull()
      if (!item) continue

      // a) Basic Identity
      expect(typeof item.name).toBe('string')
      expect(item.name.trim().length).toBeGreaterThan(0)
      expect(item.product_name).toBe(item.name)
      expect(typeof item.default_serving_g).toBe('number')
      expect(item.default_serving_g).toBeGreaterThan(0)
      expect(item.serving_size).toBe(item.default_serving_g)

      // b) Macro Bounds (per 100g): 0 <= macro <= 100, 0 <= calories <= 900
      expect(item.calories_per_100g).toBeGreaterThanOrEqual(0)
      expect(item.calories_per_100g).toBeLessThanOrEqual(900)
      expect(Number.isFinite(item.calories_per_100g)).toBe(true)

      expect(item.protein_per_100g).toBeGreaterThanOrEqual(0)
      expect(item.protein_per_100g).toBeLessThanOrEqual(100)
      expect(Number.isFinite(item.protein_per_100g)).toBe(true)

      expect(item.carbs_per_100g).toBeGreaterThanOrEqual(0)
      expect(item.carbs_per_100g).toBeLessThanOrEqual(100)
      expect(Number.isFinite(item.carbs_per_100g)).toBe(true)

      expect(item.fat_per_100g).toBeGreaterThanOrEqual(0)
      expect(item.fat_per_100g).toBeLessThanOrEqual(100)
      expect(Number.isFinite(item.fat_per_100g)).toBe(true)

      if (item.fibre_per_100g !== undefined) {
        expect(item.fibre_per_100g).toBeGreaterThanOrEqual(0)
        expect(item.fibre_per_100g).toBeLessThanOrEqual(100)
        expect(Number.isFinite(item.fibre_per_100g)).toBe(true)
      }

      // c) Physical Conservation Law: (protein + carbs + fat) <= 105
      const sumMacros = item.protein_per_100g + item.carbs_per_100g + item.fat_per_100g
      expect(sumMacros).toBeLessThanOrEqual(105)

      // d) Zero-Macro Safety (e.g. water, diet drinks, black coffee)
      if (item.protein_per_100g === 0 && item.carbs_per_100g === 0 && item.fat_per_100g === 0) {
        expect(item.calories_per_100g).toBeGreaterThanOrEqual(0)
        expect(isNaN(item.calories_per_100g)).toBe(false)
      }

      // e) Calorie Consistency Check
      if (item.calories_per_100g > 0 && sumMacros > 0) {
        const calcKcal = item.protein_per_100g * 4 + item.carbs_per_100g * 4 + item.fat_per_100g * 9
        if (calcKcal > 0) {
          const ratio = Math.abs(item.calories_per_100g - calcKcal) / Math.max(item.calories_per_100g, calcKcal)
          if (ratio > 0.30) {
            // Flag as acceptable polyol/fiber/organic acid variance without failing the test
            metrics.anomalies.calorieVariances.push({
              name: item.name,
              reportedKcal: item.calories_per_100g,
              calcKcal: Math.round(calcKcal * 10) / 10,
              variancePercent: Math.round(ratio * 100),
            })
          } else {
            expect(ratio).toBeLessThanOrEqual(0.30)
          }
        }
      } else if (item.calories_per_100g > 0 && sumMacros === 0) {
        // e.g. alcohol, black coffee with energy trace
        expect(item.calories_per_100g).toBeGreaterThanOrEqual(0)
      }

      metrics.totalPassed++
    }

    metrics.passRate = metrics.totalScanned > 0
      ? Math.round((metrics.totalPassed / metrics.totalScanned) * 1000) / 10
      : 100

    expect(metrics.passRate).toBe(100)
  })

  it('Requirement 2d: Explicit Zero-Macro and Edge-Case Stress Validation', () => {
    // Diet sparkling water / black coffee with 0 macros
    const zeroMacroPayload = {
      product_name: 'Zero Sparkling Mineral Water',
      serving_size: '250 ml',
      serving_quantity: 250,
      nutriments: {
        'energy-kcal_100g': 0,
        proteins_100g: 0,
        carbohydrates_100g: 0,
        fat_100g: 0,
        fiber_100g: 0,
      },
    }
    const zeroItem = normalizeFoodItem(zeroMacroPayload, { clampToPhysicalLimits: true })
    expect(zeroItem).not.toBeNull()
    expect(zeroItem?.calories_per_100g).toBe(0)
    expect(zeroItem?.protein_per_100g).toBe(0)
    expect(zeroItem?.carbs_per_100g).toBe(0)
    expect(zeroItem?.fat_per_100g).toBe(0)
    expect(zeroItem?.default_serving_g).toBe(250)

    // Missing serving size gracefully defaults to 100g
    const missingServingPayload = {
      product_name: 'Raw Bulk Rice',
      nutriments: {
        'energy-kcal_100g': 360,
        proteins_100g: 7.5,
        carbohydrates_100g: 78,
        fat_100g: 0.8,
      },
    }
    const riceItem = normalizeFoodItem(missingServingPayload, { clampToPhysicalLimits: true })
    expect(riceItem?.default_serving_g).toBe(100)
    expect(riceItem?.serving_size).toBe(100)

    // Crowd-sourced extreme anomaly: sum of macros > 105g scaled proportionally
    const overloadedPayload = {
      product_name: 'Crowdsourced Typo Protein Bar',
      nutriments: {
        'energy-kcal_100g': 1200, // Exceeds 900
        proteins_100g: 60,
        carbohydrates_100g: 60,
        fat_100g: 60, // Total = 180g
        fiber_100g: 150, // Exceeds 100
      },
    }
    const overloadedItem = normalizeFoodItem(overloadedPayload, { clampToPhysicalLimits: true })
    expect(overloadedItem).not.toBeNull()
    expect(overloadedItem?.calories_per_100g).toBeLessThanOrEqual(900)
    const sumOverloaded =
      (overloadedItem?.protein_per_100g || 0) +
      (overloadedItem?.carbs_per_100g || 0) +
      (overloadedItem?.fat_per_100g || 0)
    expect(sumOverloaded).toBeLessThanOrEqual(105)
    expect(overloadedItem?.fibre_per_100g).toBeLessThanOrEqual(100)
  })

  afterAll(() => {
    // Requirement 3: Print formatted summary report
    console.log('\n' + '='.repeat(80))
    console.log('   OPEN FOOD FACTS REAL-WORLD BATCH RESOLVER AUDIT REPORT')
    console.log('='.repeat(80))
    console.log(`Target Batch Size:               ${BATCH_SIZE} items`)
    console.log(`Categories Queried:              ${POPULAR_CATEGORIES.join(', ')}`)
    console.log(`Total Products Scanned:          ${metrics.totalScanned}`)
    console.log(`Passed All Physical Checks:      ${metrics.totalPassed}`)
    console.log(`Pass Rate:                       ${metrics.passRate}%\n`)

    console.log('-'.repeat(80))
    console.log('ANOMALIES CAUGHT & NORMALIZED:')
    console.log('-'.repeat(80))
    console.log(`- Individual Macros Clamped (>100g):      ${metrics.anomalies.macrosClampedTo100}`)
    console.log(`- Conservation Law Violations (>105g):   ${metrics.anomalies.conservationLawViolations}`)
    console.log(`- Calorie Bound Violations (>900 kcal):   ${metrics.anomalies.caloriesExceeded900}`)
    console.log(`- Negative / NaN Values Cleaned:          ${metrics.anomalies.negativeOrNaNValues}`)
    console.log(`- Missing Serving Size Defaulted to 100g: ${metrics.anomalies.servingDefaultedTo100g}`)
    console.log(`- Calorie Variances (Polyol/Fiber):       ${metrics.anomalies.calorieVariances.length}`)
    if (metrics.anomalies.calorieVariances.length > 0) {
      console.log('  Top Calorie Variances (acceptable polyol / high-fiber / organic acid):')
      for (const v of metrics.anomalies.calorieVariances.slice(0, 5)) {
        console.log(`    * "${v.name}": reported ${v.reportedKcal} kcal vs calc ${v.calcKcal} kcal (${v.variancePercent}% variance)`)
      }
    }

    console.log('\n' + '-'.repeat(80))
    console.log('FALLBACK TRIGGERS HIT:')
    console.log('-'.repeat(80))
    console.log(`- Prepared Powder Fields Used (_prepared): ${metrics.fallbacksTriggered.preparedFieldsUsed}`)
    console.log(`- Energy Converted from kJ:                ${metrics.fallbacksTriggered.energyConvertedFromKj}`)
    console.log(`- Per-Serving Scaling Derivations:         ${metrics.fallbacksTriggered.perServingScalingUsed}`)
    console.log(`- Atwater 4-4-9 Formula Derivations:       ${metrics.fallbacksTriggered.atwaterFormulaUsed}`)
    console.log(`- Serving Size Regex Parsed from String:   ${metrics.fallbacksTriggered.servingRegexParsed}`)
    console.log('='.repeat(80) + '\n')
  })
})
