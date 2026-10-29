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

  it('returns null if product name is completely missing', () => {
    const raw = {
      nutriments: { proteins_100g: 20 },
    }
    expect(normalizeOffProduct(raw)).toBeNull()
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
  })
})

