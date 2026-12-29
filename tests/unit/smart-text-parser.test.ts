// =============================================================================
// tests/unit/smart-text-parser.test.ts — Smart text & nutrition label OCR tests
// VibeMacros
// =============================================================================

import {
  parseSmartMealTextLocal,
  parseSmartMealText,
} from '../../frontend/src/lib/smart-text-parser'
import {
  parseNutritionLabelText,
  extractTextWithBrowserOcr,
  preprocessRgbaForOcr,
  OCR_PSM_MODE,
  OCR_FALLBACK_PSM_MODE,
} from '../../frontend/src/lib/nutrition-ocr'

describe('parseSmartMealTextLocal', () => {
  it('parses "2 slices sourdough, 2 eggs, 15g butter" with built-in staples', () => {
    const items = parseSmartMealTextLocal('2 slices sourdough, 2 eggs, 15g butter')
    expect(items).toHaveLength(3)

    expect(items[0].name).toBe('Sourdough bread')
    expect(items[0].grams).toBe(76) // 2 × 38g
    expect(items[0].matchedFrom).toBe('builtin')

    expect(items[1].name).toBe('Whole egg')
    expect(items[1].grams).toBe(100) // 2 × 50g
    expect(items[1].protein_g).toBeCloseTo(12.6, 1)

    expect(items[2].name).toBe('Butter')
    expect(items[2].grams).toBe(15)
    expect(items[2].fat_g).toBeCloseTo(12.2, 1)
  })

  it('parses trailing grams like "chicken breast 180g, jasmine rice 200g"', () => {
    const items = parseSmartMealTextLocal('chicken breast 180g, jasmine rice 200g')
    expect(items).toHaveLength(2)

    expect(items[0].name).toBe('Chicken breast (cooked)')
    expect(items[0].grams).toBe(180)
    expect(items[0].protein_g).toBeCloseTo(55.8, 1)

    expect(items[1].name).toBe('Jasmine rice (cooked)')
    expect(items[1].grams).toBe(200)
    expect(items[1].carbs_g).toBe(56)
  })

  it('prioritizes pinned foods and custom serving presets', () => {
    const items = parseSmartMealTextLocal('1.5 scoops gold whey', {
      pinnedFoods: [
        {
          key: 'nm:gold whey',
          name: 'Gold Whey Isolate',
          calories_per_100g: 370,
          protein_per_100g: 85,
          carbs_per_100g: 3,
          fat_per_100g: 1.5,
          pinnedAt: Date.now(),
        },
      ],
      servingPresets: {
        'nm:gold whey': [{ id: 'p1', label: '1 scoop', grams: 32 }],
      },
    })

    expect(items).toHaveLength(1)
    expect(items[0].matchedFrom).toBe('pinned')
    expect(items[0].grams).toBe(48) // 1.5 × 32g custom scoop
    expect(items[0].protein_g).toBeCloseTo(40.8, 1)
  })

  it('handles unmatched foods gracefully without throwing', () => {
    const items = parseSmartMealTextLocal('120g mystery dragon stew')
    expect(items).toHaveLength(1)
    expect(items[0].matchedFrom).toBe('unmatched')
    expect(items[0].grams).toBe(120)
    expect(items[0].calories).toBe(0)
  })
})

describe('parseSmartMealText LLM adapter fallback', () => {
  it('falls back to local parser with warning when endpoint fails', async () => {
    const failingFetch = jest.fn(async () => {
      throw new Error('Network error')
    }) as unknown as typeof fetch

    const res = await parseSmartMealText('150g chicken breast', {
      endpoint: 'https://example.invalid/parse',
      fetcher: failingFetch,
    })

    expect(failingFetch).toHaveBeenCalledTimes(1)
    expect(res.source).toBe('local')
    expect(res.warning).toBeDefined()
    expect(res.items[0].name).toBe('Chicken breast (cooked)')
    expect(res.items[0].grams).toBe(150)
  })
})

describe('parseNutritionLabelText', () => {
  it('parses UK/EU per-100g labels with kJ/kcal and decimal commas', () => {
    const parsed = parseNutritionLabelText(`
      Nutrition Information
      Typical Values Per 100g
      Energy 1520 kJ / 363 kcal
      Fat 9,2g
      Carbohydrate 42g
      Protein 24,5g
    `)

    expect(parsed.basis).toBe('per_100g')
    expect(parsed.calories).toBe(363)
    expect(parsed.fat_g).toBe(9.2)
    expect(parsed.carbs_g).toBe(42)
    expect(parsed.protein_g).toBe(24.5)
    expect(parsed.confidence).toBe('high')
  })

  it('parses US per-serving labels and serving size', () => {
    const parsed = parseNutritionLabelText(`
      Nutrition Facts
      Serving size 1 bar (55g)
      Calories 220
      Total Fat 8g
      Total Carbohydrate 24g
      Protein 20g
    `)

    expect(parsed.basis).toBe('per_serving')
    expect(parsed.serving_g).toBe(55)
    expect(parsed.calories).toBe(220)
    expect(parsed.fat_g).toBe(8)
    expect(parsed.carbs_g).toBe(24)
    expect(parsed.protein_g).toBe(20)
    expect(parsed.confidence).toBe('high')
  })

  it('converts kJ to kcal when only kJ is listed', () => {
    const parsed = parseNutritionLabelText('Per 100g Energy 837 kJ Protein 10g')
    expect(parsed.calories).toBe(200)
    expect(parsed.protein_g).toBe(10)
    expect(parsed.confidence).toBe('medium')
  })

  it('normalizes OCR typo and spacing noise like "kca1" and "24 . 5 g"', () => {
    const parsed = parseNutritionLabelText('Per 100g 363 kca1 Fat 9 . 2 g Protein 24 . 5 g')
    expect(parsed.calories).toBe(363)
    expect(parsed.fat_g).toBe(9.2)
    expect(parsed.protein_g).toBe(24.5)
    expect(parsed.confidence).toBe('high')
  })

  it('extracts macros cleanly from noisy Fulfil bar OCR snippet with border symbols', () => {
    const noisyFulfil = [
      'Energy 1640 kJ / 392 kcaI',
      'tat | 14g ~ [6.2g',
      'Carbohvdrate | 34g [15g',
      'votein" 5 7 [37g ~ [15g',
      '[Salt {064g [0.269',
    ].join('\n')

    const parsed = parseNutritionLabelText(noisyFulfil)
    expect(parsed.calories).toBe(392)
    expect(parsed.fat_g).toBe(14)
    expect(parsed.carbs_g).toBe(34)
    expect(parsed.protein_g).toBe(37)
    expect(parsed.confidence).toBe('high')

    // Standalone protein + salt snippet must not misread Salt as Fat
    const proteinAndSalt = 'votein" 5 7 [37g ~ [15g\n[Salt {064g [0.269'
    const partial = parseNutritionLabelText(proteinAndSalt)
    expect(partial.protein_g).toBe(37)
    expect(partial.fat_g).toBeUndefined()
  })

  it('handles additional protein, fat, carb, and calorie typo aliases without matching saturates or salt', () => {
    expect(parseNutritionLabelText('proteln | 22g').protein_g).toBe(22)
    expect(parseNutritionLabelText('pr0tein { 18.5g').protein_g).toBe(18.5)
    expect(parseNutritionLabelText('proten ] 30g').protein_g).toBe(30)
    expect(parseNutritionLabelText('potein 24g').protein_g).toBe(24)
    expect(parseNutritionLabelText('fratein 37g').protein_g).toBe(37)
    expect(parseNutritionLabelText('carbohydate 29g').carbs_g).toBe(29)
    expect(parseNutritionLabelText('pat 15g').fat_g).toBe(15)
    expect(parseNutritionLabelText('energv 215 kca1').calories).toBe(215)
    expect(parseNutritionLabelText('of which saturates 8.6g\nSalt 0.64g').fat_g).toBeUndefined()
  })

  it('prefers Per 100g first column, ignores kJ when kcal present, and recovers border-merged digits', () => {
    const fulfilTable = [
      'Nutritional Information | Per 100 g | Per 40 g',
      'Energy (kJ) | 1574 kJ | 619 kJ',
      'Energy (kcal) | 370 kcal | 148 kcal',
      'Fat | 115g | 6.0g',
      'of which saturates | 8.6g | 3.5g',
      'Carbohydrate | 299 | 119',
      'Protein | 37g | 15g',
      'Salt | 0.64g | 0.26g',
    ].join('\n')

    const parsed = parseNutritionLabelText(fulfilTable)
    expect(parsed.basis).toBe('per_100g')
    expect(parsed.calories).toBe(370)
    expect(parsed.fat_g).toBe(15) // 115g leading border "1" recovered -> 15
    expect(parsed.carbs_g).toBe(29) // 299 trailing "g"->9 recovered -> 29
    expect(parsed.protein_g).toBe(37)
    expect(parsed.confidence).toBe('high')
  })
})

describe('preprocessRgbaForOcr', () => {
  it('separates dark text on a bright yellow wrapper background into crisp black-on-white', () => {
    const w = 64
    const h = 64
    const px = new Uint8ClampedArray(w * h * 4)

    // Fill with bright yellow packaging rgb(240, 200, 20)
    for (let i = 0; i < w * h; i++) {
      px[i * 4] = 240
      px[i * 4 + 1] = 200
      px[i * 4 + 2] = 20
      px[i * 4 + 3] = 255
    }
    // Draw a dark text stroke block in the center rgb(35, 30, 25)
    for (let y = 24; y < 38; y++) {
      for (let x = 24; x < 38; x++) {
        const idx = (y * w + x) * 4
        px[idx] = 35
        px[idx + 1] = 30
        px[idx + 2] = 25
      }
    }

    preprocessRgbaForOcr(px, w, h, { suppressLines: false })

    // Corner yellow background pixel must whiten cleanly
    expect(px[0]).toBeGreaterThanOrEqual(240)
    expect(px[1]).toBe(px[0])
    expect(px[2]).toBe(px[0])

    // Center dark text pixel must stay crisp black
    const centerIdx = (30 * w + 30) * 4
    expect(px[centerIdx]).toBeLessThanOrEqual(40)
  })
})

describe('extractTextWithBrowserOcr (tesseract.js fallback)', () => {
  it('uses tesseractLoader by default with offline WebView-safe options, runs dual-pass PSM fallback when <3 fields matched, and terminates worker', async () => {
    const callOrder: string[] = []
    const terminate = jest.fn(async () => undefined)
    const setParameters = jest.fn(async (params: Record<string, string>) => {
      callOrder.push(`setParameters:${params.tessedit_pageseg_mode}`)
    })
    let recCalls = 0
    const recognize = jest.fn(async () => {
      recCalls++
      callOrder.push(`recognize:${recCalls}`)
      return recCalls === 1
        ? { data: { text: 'Per 100g 250 kcal Protein 20g' } }
        : { data: { text: 'Fat 10g\nCarbohydrate 25g' } }
    })
    const createWorker = jest.fn(async (_lang: string, _oem: number, opts: any) => {
      expect(opts.workerBlobURL).toBe(false)
      expect(opts.gzip).toBe(false)
      expect(opts.cacheMethod).toBe('none')
      expect(opts.workerPath).toMatch(/\/tesseract\/worker\.min\.js$/)
      expect(opts.corePath).toMatch(/\/tesseract\/$/)
      expect(opts.langPath).toMatch(/\/tesseract$/)
      expect(typeof opts.errorHandler).toBe('function')
      opts.logger?.({ status: 'recognizing text', progress: 0.65 })
      return { setParameters, recognize, terminate }
    })

    const progressUpdates: Array<{ status: string; progress: number }> = []
    const fakeBlob = new Blob(['img'], { type: 'image/jpeg' })
    const res = await extractTextWithBrowserOcr(fakeBlob, {
      onProgress: (u) => progressUpdates.push(u),
      tesseractLoader: async () => ({ createWorker }),
    })

    expect(createWorker).toHaveBeenCalledTimes(1)
    expect(setParameters).toHaveBeenCalledWith({ tessedit_pageseg_mode: OCR_PSM_MODE })
    expect(setParameters).toHaveBeenCalledWith({ tessedit_pageseg_mode: OCR_FALLBACK_PSM_MODE })
    expect(callOrder).toEqual([
      `setParameters:${OCR_PSM_MODE}`,
      'recognize:1',
      `setParameters:${OCR_FALLBACK_PSM_MODE}`,
      'recognize:2',
    ])
    expect(terminate).toHaveBeenCalledTimes(1)
    expect(res.engine).toBe('tesseract.js')
    expect(res.supported).toBe(true)
    expect(parseNutritionLabelText(res.text)).toMatchObject({
      calories: 250,
      protein_g: 20,
      fat_g: 10,
      carbs_g: 25,
    })
    expect(progressUpdates.some((u) => u.progress === 0.65)).toBe(true)
  })

  it('rejects immediately via errorHandler when createWorker hangs (tesseract.js v7 swallowed rejection)', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const fakeBlob = new Blob(['img'], { type: 'image/jpeg' })
    const res = await extractTextWithBrowserOcr(fakeBlob, {
      tesseractLoader: async () => ({
        createWorker: (_lang: string, _oem: number, opts: any) =>
          new Promise(() => {
            setTimeout(() => opts.errorHandler('Network error fetching eng.traineddata'), 10)
          }),
      }),
    })
    errSpy.mockRestore()

    expect(res.supported).toBe(false)
    expect(res.engine).toBe('tesseract.js')
    expect(res.error).toBe('Network error fetching eng.traineddata')
  })

  it('times out cleanly and returns an explicit error when init or recognize hangs', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const fakeBlob = new Blob(['img'], { type: 'image/jpeg' })

    const initTimeoutRes = await extractTextWithBrowserOcr(fakeBlob, {
      initTimeoutMs: 30,
      tesseractLoader: async () => ({
        createWorker: () => new Promise(() => {}),
      }),
    })
    expect(initTimeoutRes.supported).toBe(false)
    expect(initTimeoutRes.error).toMatch(/timed out while loading/i)

    const terminate = jest.fn(async () => undefined)
    const recTimeoutRes = await extractTextWithBrowserOcr(fakeBlob, {
      recognizeTimeoutMs: 30,
      tesseractLoader: async () => ({
        createWorker: async () => ({
          recognize: () => new Promise(() => {}),
          terminate,
        }),
      }),
    })
    errSpy.mockRestore()

    expect(recTimeoutRes.supported).toBe(false)
    expect(recTimeoutRes.error).toMatch(/timed out while reading/i)
    expect(terminate).toHaveBeenCalledTimes(1)
  })

  it('returns an explicit error message when tesseract.js throws', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const fakeBlob = new Blob(['img'], { type: 'image/jpeg' })
    const res = await extractTextWithBrowserOcr(fakeBlob, {
      tesseractLoader: async () => ({
        createWorker: async () => {
          throw new Error('WASM init failed')
        },
      }),
    })
    errSpy.mockRestore()

    expect(res.supported).toBe(false)
    expect(res.engine).toBe('tesseract.js')
    expect(res.text).toBe('')
    expect(res.error).toBe('WASM init failed')
  })
})
