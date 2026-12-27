// =============================================================================
// tests/unit/open-food-facts.test.ts — Unit tests for Open Food Facts Client
// VibeMacros V2
// =============================================================================

import {
  parseNutrientValue,
  parseServingGrams,
  normalizeOffProduct,
  fetchProductByBarcode,
  searchOpenFoodFacts,
  clampMacro,
  extractMacroValue,
  extractEnergyKcal,
  OFF_CACHE_STORAGE_KEY,
  cacheBarcodeProduct,
  getCachedBarcodeProduct,
  getCachedSearchResults,
  getRecentCachedOffFoods,
  clearOffCache,
} from '../../frontend/src/lib/open-food-facts'

describe('Open Food Facts: Nutrient parser', () => {
  it('parses valid numeric values', () => {
    expect(parseNutrientValue(25.5)).toBe(25.5)
    expect(parseNutrientValue(0)).toBe(0)
  })

  it('parses string values with dot or comma decimal separator', () => {
    expect(parseNutrientValue('14.2')).toBe(14.2)
    expect(parseNutrientValue('14,2')).toBe(14.2)
  })

  it('clamps negative numbers to 0', () => {
    expect(parseNutrientValue(-5)).toBe(0)
    expect(parseNutrientValue('-10.5')).toBe(0)
  })

  it('handles invalid or non-numeric inputs safely', () => {
    expect(parseNutrientValue(undefined)).toBe(0)
    expect(parseNutrientValue(null)).toBe(0)
    expect(parseNutrientValue('not-a-number')).toBe(0)
  })
})

describe('Open Food Facts: Serving size parser', () => {
  it('uses numeric serving_quantity when valid', () => {
    const res = parseServingGrams(35, '35g')
    expect(res.grams).toBe(35)
    expect(res.label).toBe('35g')
  })

  it('extracts grams from serving size string if serving_quantity missing', () => {
    const res1 = parseServingGrams(undefined, '1 bar (45 g)')
    expect(res1.grams).toBe(45)

    const res2 = parseServingGrams(undefined, '1 scoop (32g)')
    expect(res2.grams).toBe(32)

    const res3 = parseServingGrams(null, '250 ml')
    expect(res3.grams).toBe(250)
  })

  it('defaults to 100g if no quantity or string match found', () => {
    const res = parseServingGrams(undefined, undefined)
    expect(res.grams).toBe(100)
    expect(res.label).toBeUndefined()
  })

  it('preserves decimal serving sizes without rounding to integers', () => {
    expect(parseServingGrams(44.2, '44.2g').grams).toBe(44.2)
    expect(parseServingGrams(undefined, '1 bar (44.2 g)').grams).toBe(44.2)
    expect(parseServingGrams(undefined, '44,2g').grams).toBe(44.2)
    expect(parseServingGrams(100, '100g').grams).toBe(100)
  })
})

describe('Open Food Facts: Product normalizer', () => {
  it('normalizes full product data correctly', () => {
    const raw = {
      code: '3017620422003',
      product_name: 'Nutella',
      brands: 'Ferrero',
      serving_quantity: 15,
      serving_size: '15g',
      nutriments: {
        'energy-kcal_100g': 539,
        proteins_100g: 6.3,
        carbohydrates_100g: 57.5,
        fat_100g: 30.9,
        fiber_100g: 3.2,
      },
    }

    const item = normalizeOffProduct(raw)
    expect(item).not.toBeNull()
    expect(item?.name).toBe('Nutella')
    expect(item?.brand).toBe('Ferrero')
    expect(item?.barcode).toBe('3017620422003')
    expect(item?.calories_per_100g).toBe(539)
    expect(item?.protein_per_100g).toBe(6.3)
    expect(item?.carbs_per_100g).toBe(57.5)
    expect(item?.fat_per_100g).toBe(30.9)
    expect(item?.fibre_per_100g).toBe(3.2)
    expect(item?.default_serving_g).toBe(15)
    expect(item?.source).toBe('open_food_facts')
  })

  it('converts energy from kJ to kcal if energy-kcal is missing', () => {
    const raw = {
      product_name: 'Greek Yogurt',
      nutriments: {
        'energy-kj_100g': 418.4, // 418.4 kJ = ~100 kcal
        proteins_100g: 10,
        carbohydrates_100g: 4,
        fat_100g: 0,
      },
    }

    const item = normalizeOffProduct(raw)
    expect(item?.calories_per_100g).toBe(100)
  })

  it('estimates calories using 4-4-9 formula if energy fields are 0', () => {
    const raw = {
      product_name: 'Whey Isolate',
      nutriments: {
        proteins_100g: 80, // 80 * 4 = 320
        carbohydrates_100g: 2, // 2 * 4 = 8
        fat_100g: 1, // 1 * 9 = 9
      },
    }

    const item = normalizeOffProduct(raw)
    expect(item?.calories_per_100g).toBe(337)
  })

  it('normalizes prepared powders (Cadbury Hot Chocolate 5034660021582) resolving to dry powder base values (~404 kcal and 6.4g protein)', () => {
    // Exact Cadbury 5034660021582 Open Food Facts JSON payload structure
    const cadburyRaw = {
      code: '5034660021582',
      product_name: 'Hot Chocolate Powder',
      brands: 'Cadbury',
      categories_tags: [
        'en:beverages-and-beverages-preparations',
        'en:cocoa-powders',
        'en:instant-chocolate-powders',
      ],
      nutrition_data_prepared: 'on',
      serving_quantity: 18,
      serving_size: '18g',
      nutriments: {
        carbohydrates_prepared: 133.333333333333,
        carbohydrates_prepared_100g: 133.333333333333,
        carbohydrates_prepared_serving: 24,
        carbohydrates_prepared_value: 133.333333333333,
        carbohydrates_unit: 'g',
        'energy-kcal_prepared': 933.333333333333,
        'energy-kcal_prepared_100g': 933.333333333333,
        'energy-kcal_prepared_serving': 168,
        'energy-kcal_prepared_value': 933.333333333333,
        'energy-kcal_unit': 'kcal',
        'energy-kj_prepared': 3944.44444444444,
        'energy-kj_prepared_100g': 3944.44444444444,
        'energy-kj_prepared_serving': 710,
        'energy-kj_prepared_value': 3944.44444444444,
        'energy-kj_unit': 'kJ',
        energy_prepared: 3944.44444444444,
        energy_prepared_100g: 3944.44444444444,
        energy_prepared_serving: 710,
        energy_prepared_value: 3944.44444444444,
        energy_unit: 'kJ',
        fat_prepared: 22.7777777777778,
        fat_prepared_100g: 22.7777777777778,
        fat_prepared_serving: 4.1,
        fat_prepared_value: 22.7777777777778,
        fat_unit: 'g',
        fiber_prepared: 9.44444444444444,
        fiber_prepared_100g: 9.44444444444444,
        fiber_prepared_serving: 1.7,
        fiber_prepared_value: 9.44444444444444,
        fiber_unit: 'g',
        proteins_prepared: 43.8888888888889,
        proteins_prepared_100g: 43.8888888888889,
        proteins_prepared_serving: 7.9,
        proteins_prepared_value: 43.8888888888889,
        proteins_unit: 'g',
        'saturated-fat_prepared': 15,
        'saturated-fat_prepared_100g': 15,
        'saturated-fat_prepared_serving': 2.7,
        'saturated-fat_prepared_value': 15,
        'saturated-fat_unit': 'g',
      },
    }

    const item = normalizeOffProduct(cadburyRaw)
    expect(item).not.toBeNull()
    expect(item?.name).toBe('Hot Chocolate Powder')
    expect(item?.brand).toBe('Cadbury')
    expect(item?.barcode).toBe('5034660021582')
    // Correctly resolves dry powder base values (~404 kcal and 6.4g protein)
    expect(item?.calories_per_100g).toBeCloseTo(404, 0)
    expect(item?.protein_per_100g).toBeCloseTo(6.4, 1)
    expect(item?.default_serving_g).toBe(18)
    expect(item?.serving_label).toBe('18g')
    expect(item?.source).toBe('open_food_facts')
  })

  it('derives values from per-serving fields when _100g and _prepared_100g are missing', () => {
    const raw = {
      product_name: 'Protein Shake Powder',
      serving_quantity: 25,
      serving_size: '25g',
      nutriments: {
        'energy-kcal_prepared_serving': 100, // 100 kcal / 25g * 100 = 400 kcal/100g
        proteins_prepared_serving: 20,       // 20g / 25g * 100 = 80g/100g
        carbohydrates_prepared_serving: 2,   // 2g / 25g * 100 = 8g/100g
        fat_prepared_serving: 1.5,           // 1.5g / 25g * 100 = 6g/100g
        fiber_prepared_serving: 1,           // 1g / 25g * 100 = 4g/100g
      },
    }

    const item = normalizeOffProduct(raw)
    expect(item).not.toBeNull()
    expect(item?.calories_per_100g).toBe(400)
    expect(item?.protein_per_100g).toBe(80)
    expect(item?.carbs_per_100g).toBe(8)
    expect(item?.fat_per_100g).toBe(6)
    expect(item?.fibre_per_100g).toBe(4)
  })

  it('returns null if product name is completely missing', () => {
    const raw = {
      nutriments: { proteins_100g: 20 },
    }
    expect(normalizeOffProduct(raw)).toBeNull()
  })
})

describe('Open Food Facts: clampMacro safeguard', () => {
  it('clamps values greater than 100 to 100', () => {
    expect(clampMacro(133.33)).toBe(100)
    expect(clampMacro(100.1)).toBe(100)
  })

  it('clamps negative values to 0', () => {
    expect(clampMacro(-5)).toBe(0)
    expect(clampMacro(-0.01)).toBe(0)
  })

  it('clamps NaN to 0', () => {
    expect(clampMacro(NaN)).toBe(0)
  })

  it('preserves valid macro numbers between 0 and 100', () => {
    expect(clampMacro(0)).toBe(0)
    expect(clampMacro(43.88)).toBe(43.88)
    expect(clampMacro(100)).toBe(100)
  })
})

describe('Open Food Facts: Energy fallback hierarchy', () => {
  it('Priority 1: prefers energy-kcal_100g over all others', () => {
    const nutriments = {
      'energy-kcal_100g': 250,
      'energy-kcal_prepared_100g': 300,
      'energy-kcal_value': 350,
      'energy-kj_100g': 1673.6,
      'energy-kcal_prepared_serving': 50,
    }
    expect(extractEnergyKcal(nutriments, 20)).toBe(250)
  })

  it('Priority 2: falls back to energy-kcal_prepared_100g', () => {
    const nutriments = {
      'energy-kcal_prepared_100g': 300,
      'energy-kcal_value': 350,
      'energy-kj_100g': 1673.6,
      'energy-kcal_prepared_serving': 50,
    }
    expect(extractEnergyKcal(nutriments, 20)).toBe(300)
  })

  it('Priority 3: falls back to energy-kcal_value', () => {
    const nutriments = {
      'energy-kcal_value': 350,
      'energy-kj_100g': 1673.6,
      'energy-kcal_prepared_serving': 50,
    }
    expect(extractEnergyKcal(nutriments, 20)).toBe(350)
  })

  it('Priority 4: converts energy-kj_100g or energy-kj_prepared_100g divided by 4.184', () => {
    const nutriments1 = {
      'energy-kj_100g': 418.4,
      'energy-kcal_prepared_serving': 50,
    }
    expect(extractEnergyKcal(nutriments1, 20)).toBeCloseTo(100, 1)

    const nutriments2 = {
      'energy-kj_prepared_100g': 836.8,
    }
    expect(extractEnergyKcal(nutriments2, 20)).toBeCloseTo(200, 1)
  })

  it('Priority 4: respects energy_unit / energy-unit for bare energy fields', () => {
    expect(extractEnergyKcal({ energy_100g: 250, energy_unit: 'kcal' }, 20)).toBe(250)
    expect(extractEnergyKcal({ energy: 180, 'energy-unit': 'kcal' }, 20)).toBe(180)
    expect(extractEnergyKcal({ energy_100g: 418.4, energy_unit: 'kJ' }, 20)).toBeCloseTo(100, 1)
    expect(extractEnergyKcal({ energy_100g: 418.4 }, 20)).toBeCloseTo(100, 1)
  })

  it('Priority 5: derives from per-serving energy-kcal_prepared_serving and serving_quantity', () => {
    const nutriments = {
      'energy-kcal_prepared_serving': 60,
    }
    // 60 kcal / 20g * 100 = 300 kcal/100g
    expect(extractEnergyKcal(nutriments, 20)).toBe(300)
  })

  it('returns 0 if no energy fields or serving quantity present', () => {
    expect(extractEnergyKcal({}, 20)).toBe(0)
    expect(extractEnergyKcal({ 'energy-kcal_prepared_serving': 50 }, 0)).toBe(0)
  })
})

describe('Open Food Facts: Macro keys fallback hierarchy', () => {
  it('Priority 1: prefers ${K}_100g', () => {
    const nutriments = {
      proteins_100g: 25,
      proteins_prepared_100g: 30,
      proteins_value: 35,
      proteins_prepared_serving: 10,
    }
    expect(extractMacroValue(nutriments, 'proteins', 20)).toBe(25)
  })

  it('Priority 2: falls back to ${K}_prepared_100g', () => {
    const nutriments = {
      proteins_prepared_100g: 30,
      proteins_value: 35,
      proteins_prepared_serving: 10,
    }
    expect(extractMacroValue(nutriments, 'proteins', 20)).toBe(30)
  })

  it('Priority 3: falls back to ${K}_value', () => {
    const nutriments = {
      proteins_value: 35,
      proteins_prepared_serving: 10,
    }
    expect(extractMacroValue(nutriments, 'proteins', 20)).toBe(35)
  })

  it('Priority 4: falls back to per-serving scaling and clamps to 100', () => {
    const nutriments = {
      carbohydrates_prepared_serving: 24,
    }
    // 24 / 18 * 100 = 133.33 -> clamped to 100
    expect(extractMacroValue(nutriments, 'carbohydrates', 18)).toBe(100)
  })

  it('handles fiber / fibre field spellings correctly', () => {
    const nutrimentsUk = {
      fibre_100g: 5.5,
    }
    expect(extractMacroValue(nutrimentsUk, 'fiber', 20)).toBe(5.5)

    const nutrimentsUkPrepared = {
      fibre_prepared_100g: 4.2,
    }
    expect(extractMacroValue(nutrimentsUkPrepared, 'fiber', 20)).toBe(4.2)
  })

  it('Priority 5: falls back to 0', () => {
    expect(extractMacroValue({}, 'fat', 20)).toBe(0)
  })
})

describe('Open Food Facts: fetchProductByBarcode API client', () => {
  it('rejects invalid or malformed barcode strings without network call', async () => {
    const mockFetch = jest.fn()
    const res1 = await fetchProductByBarcode('abc', mockFetch as unknown as typeof fetch)
    const res2 = await fetchProductByBarcode('12', mockFetch as unknown as typeof fetch)
    expect(res1).toBeNull()
    expect(res2).toBeNull()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('returns parsed product on successful API response', async () => {
    const mockResponse = {
      status: 1,
      product: {
        product_name: 'Chobani Greek Yogurt',
        brands: 'Chobani',
        nutriments: {
          'energy-kcal_100g': 97,
          proteins_100g: 11,
          carbohydrates_100g: 3.8,
          fat_100g: 0.2,
        },
      },
    }

    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue(mockResponse),
    })

    const result = await fetchProductByBarcode(
      '0894700010045',
      mockFetch as unknown as typeof fetch
    )
    expect(result).not.toBeNull()
    expect(result?.name).toBe('Chobani Greek Yogurt')
    expect(result?.brand).toBe('Chobani')
    expect(result?.protein_per_100g).toBe(11)
    expect(result?.barcode).toBe('0894700010045')
  })

  it('handles product not found response', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ status: 0, status_verbose: 'product not found' }),
    })

    const result = await fetchProductByBarcode(
      '9999999999999',
      mockFetch as unknown as typeof fetch
    )
    expect(result).toBeNull()
  })
})

describe('Open Food Facts: searchOpenFoodFacts', () => {
  it('returns empty array for search query with less than 2 characters', async () => {
    const mockFetch = jest.fn()
    const res = await searchOpenFoodFacts('a', 10, mockFetch as unknown as typeof fetch)
    expect(res).toEqual([])
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('fetches and normalizes search result items', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        products: [
          {
            product_name: 'Organic Rolled Oats',
            brands: 'Quaker',
            nutriments: {
              'energy-kcal_100g': 375,
              proteins_100g: 13,
              carbohydrates_100g: 62,
              fat_100g: 7,
            },
          },
        ],
      }),
    })

    const res = await searchOpenFoodFacts('rolled oats', 5, mockFetch as unknown as typeof fetch)
    expect(res).toHaveLength(1)
    expect(res[0].name).toBe('Organic Rolled Oats')
    expect(res[0].protein_per_100g).toBe(13)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/cgi/search.pl?search_terms=rolled%20oats&search_simple=1&action=process&json=1&page_size=5'),
      expect.anything()
    )
  })

  it('targets country-specific domain (uk.openfoodfacts.org) and includes sort_by for UK country', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ products: [] }),
    })

    await searchOpenFoodFacts('ben & jerry’s / cookie dough', 20, 'UK', mockFetch as unknown as typeof fetch)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('https://uk.openfoodfacts.org/cgi/search.pl?search_terms=ben%20%26%20jerry%E2%80%99s%20%2F%20cookie%20dough'),
      expect.anything()
    )
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('lc=en&sort_by=unique_scans_n'),
      expect.anything()
    )
  })

  it('targets us.openfoodfacts.org domain for US country setting', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({ products: [] }),
    })

    await searchOpenFoodFacts('milk', 20, 'US', mockFetch as unknown as typeof fetch)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('https://us.openfoodfacts.org/cgi/search.pl?search_terms=milk'),
      expect.anything()
    )
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('lc=en&sort_by=unique_scans_n'),
      expect.anything()
    )
  })

  it('filters out products with missing names', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({
        products: [
          {
            product_name: '',
            brands: 'Unknown',
            nutriments: { 'energy-kcal_100g': 100, proteins_100g: 10 },
          },
          {
            product_name: 'Cheddar Cheese',
            brands: 'Cathedral City',
            nutriments: { 'energy-kcal_100g': 416, proteins_100g: 25.4, fat_100g: 34.9, carbohydrates_100g: 0.1 },
          },
        ],
      }),
    })

    const res = await searchOpenFoodFacts('cheddar', 10, 'UK', mockFetch as unknown as typeof fetch)
    expect(res).toHaveLength(1)
    expect(res[0].name).toBe('Cheddar Cheese')
    expect(res[0].brand).toBe('Cathedral City')
  })
})

describe('Open Food Facts: Persistent localStorage cache', () => {
  let mockStorage: Record<string, string> = {}
  const origWindow = (global as any).window
  const origLocalStorage = (global as any).localStorage

  beforeEach(() => {
    mockStorage = {}
    const localStorageMock = {
      getItem: (key: string) => (key in mockStorage ? mockStorage[key] : null),
      setItem: (key: string, value: string) => { mockStorage[key] = String(value) },
      removeItem: (key: string) => { delete mockStorage[key] },
      clear: () => { mockStorage = {} },
    }
    ;(global as any).localStorage = localStorageMock
    ;(global as any).window = { localStorage: localStorageMock }
  })

  afterEach(() => {
    if (origWindow === undefined) {
      delete (global as any).window
    } else {
      ;(global as any).window = origWindow
    }
    if (origLocalStorage === undefined) {
      delete (global as any).localStorage
    } else {
      ;(global as any).localStorage = origLocalStorage
    }
  })

  it('returns cached barcode product immediately with zero network calls', async () => {
    cacheBarcodeProduct('5000159461122', {
      name: 'Snickers Bar',
      brand: 'Mars',
      calories_per_100g: 488,
      protein_per_100g: 8.6,
      carbs_per_100g: 60.5,
      fat_per_100g: 22.8,
      source: 'open_food_facts',
    })

    const mockFetch = jest.fn()
    const result = await fetchProductByBarcode(' 5000159461122 ', mockFetch as unknown as typeof fetch)
    expect(result).not.toBeNull()
    expect(result?.name).toBe('Snickers Bar')
    expect(result?.barcode).toBe('5000159461122')
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('fetches on cache miss, stores status === 1 product, and avoids re-fetching next time', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        status: 1,
        product: {
          product_name: 'Fage Total 0%',
          brands: 'Fage',
          nutriments: {
            'energy-kcal_100g': 54,
            proteins_100g: 10.3,
            carbohydrates_100g: 3.0,
            fat_100g: 0.0,
          },
        },
      }),
    })

    const first = await fetchProductByBarcode('5201054016278', mockFetch as unknown as typeof fetch)
    expect(first?.name).toBe('Fage Total 0%')
    expect(mockFetch).toHaveBeenCalledTimes(1)
    expect(mockStorage[OFF_CACHE_STORAGE_KEY]).toBeDefined()
    expect(getCachedBarcodeProduct('5201054016278')?.name).toBe('Fage Total 0%')
    expect(getRecentCachedOffFoods(5)).toHaveLength(1)

    const second = await fetchProductByBarcode('5201054016278', mockFetch as unknown as typeof fetch)
    expect(second?.name).toBe('Fage Total 0%')
    expect(mockFetch).toHaveBeenCalledTimes(1) // still 1 — zero extra network call
  })

  it('does not cache status === 0, HTTP 429 rate limits, or network errors', async () => {
    // 1. status === 0 (confirmed not found, should not retry mirror 2 or cache)
    const notFoundFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ status: 0, status_verbose: 'product not found' }),
    })
    expect(await fetchProductByBarcode('1111111111111', notFoundFetch as unknown as typeof fetch)).toBeNull()
    expect(notFoundFetch).toHaveBeenCalledTimes(1)
    expect(getCachedBarcodeProduct('1111111111111')).toBeNull()

    // 2. HTTP 429 (stops immediately without hitting mirror 2 or caching)
    const rateLimitFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: jest.fn(),
    })
    expect(await fetchProductByBarcode('2222222222222', rateLimitFetch as unknown as typeof fetch)).toBeNull()
    expect(rateLimitFetch).toHaveBeenCalledTimes(1)
    expect(getCachedBarcodeProduct('2222222222222')).toBeNull()

    // 3. Network error (never cached)
    const netErrorFetch = jest.fn().mockRejectedValue(new Error('Network down'))
    expect(await fetchProductByBarcode('3333333333333', netErrorFetch as unknown as typeof fetch)).toBeNull()
    expect(getCachedBarcodeProduct('3333333333333')).toBeNull()
  })

  it('caches successful search results and avoids repeat calls, but never caches 429', async () => {
    const okFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        products: [
          {
            product_name: 'Whole Milk',
            brands: 'Arla',
            nutriments: { 'energy-kcal_100g': 64, proteins_100g: 3.3, carbohydrates_100g: 4.7, fat_100g: 3.6 },
          },
        ],
      }),
    })

    const first = await searchOpenFoodFacts('Whole Milk', 10, 'UK', okFetch as unknown as typeof fetch)
    expect(first).toHaveLength(1)
    expect(okFetch).toHaveBeenCalledTimes(1)
    expect(getCachedSearchResults('whole milk', 'uk')).toHaveLength(1)

    const second = await searchOpenFoodFacts('  whole   milk ', 10, 'UK', okFetch as unknown as typeof fetch)
    expect(second).toHaveLength(1)
    expect(okFetch).toHaveBeenCalledTimes(1) // cache hit — zero extra network call

    const rateLimitFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: jest.fn(),
    })
    const limited = await searchOpenFoodFacts('sourdough', 10, 'UK', rateLimitFetch as unknown as typeof fetch)
    expect(limited).toEqual([])
    expect(rateLimitFetch).toHaveBeenCalledTimes(1)
    expect(getCachedSearchResults('sourdough', 'UK')).toBeNull()

    clearOffCache()
    expect(getCachedSearchResults('whole milk', 'uk')).toBeNull()
  })
})

