// =============================================================================
// lib/smart-text-parser.ts — Natural Language / Voice-Friendly Meal Parser
// VibeMacros
//
// Parses phrases like "2 slices sourdough, 2 eggs, 15g butter" into a reviewable
// list of structured meal items. Uses an optional configurable LLM endpoint with
// automatic fallback to an offline dictionary + user pinned/cached food matcher.
// =============================================================================

import type { FoodItem, PinnedFood, ServingPreset } from './types'
import { scaleMacros } from './macros'
import { getFoodKey } from './food-favorites'
import type { ExternalFoodItem } from './open-food-facts'

export const SMART_PARSER_ENDPOINT_KEY = 'vibemacros_smart_parser_endpoint'
export const SMART_PARSER_API_KEY = 'vibemacros_smart_parser_key'

export interface ParsedMealEntry {
  id: string
  name: string
  grams: number
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  food_item_id?: string
  barcode?: string
  matchedFrom: 'pinned' | 'cached' | 'builtin' | 'llm' | 'unmatched'
  originalFragment: string
}

interface BuiltinFood {
  aliases: string[]
  name: string
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  unitGrams?: Record<string, number>
  defaultGrams: number
}

const BUILTIN_FOODS: BuiltinFood[] = [
  { aliases: ['chicken breast', 'chicken'], name: 'Chicken breast (cooked)', calories_per_100g: 165, protein_per_100g: 31, carbs_per_100g: 0, fat_per_100g: 3.6, defaultGrams: 150 },
  { aliases: ['turkey breast', 'turkey'], name: 'Turkey breast', calories_per_100g: 135, protein_per_100g: 29, carbs_per_100g: 0, fat_per_100g: 1.5, defaultGrams: 150 },
  { aliases: ['egg whites', 'egg white'], name: 'Egg whites', calories_per_100g: 52, protein_per_100g: 11, carbs_per_100g: 0.7, fat_per_100g: 0.2, defaultGrams: 150 },
  { aliases: ['eggs', 'egg'], name: 'Whole egg', calories_per_100g: 143, protein_per_100g: 12.6, carbs_per_100g: 0.7, fat_per_100g: 9.5, unitGrams: { egg: 50, whole: 50, unit: 50 }, defaultGrams: 50 },
  { aliases: ['rolled oats', 'porridge oats', 'oats', 'oatmeal'], name: 'Rolled oats', calories_per_100g: 379, protein_per_100g: 13.2, carbs_per_100g: 67.7, fat_per_100g: 6.5, unitGrams: { cup: 80, scoop: 40 }, defaultGrams: 60 },
  { aliases: ['jasmine rice'], name: 'Jasmine rice (cooked)', calories_per_100g: 130, protein_per_100g: 2.7, carbs_per_100g: 28, fat_per_100g: 0.3, unitGrams: { cup: 158 }, defaultGrams: 200 },
  { aliases: ['brown rice'], name: 'Brown rice (cooked)', calories_per_100g: 123, protein_per_100g: 2.7, carbs_per_100g: 25.6, fat_per_100g: 1, unitGrams: { cup: 195 }, defaultGrams: 200 },
  { aliases: ['white rice', 'basmati rice', 'rice'], name: 'White rice (cooked)', calories_per_100g: 130, protein_per_100g: 2.7, carbs_per_100g: 28.2, fat_per_100g: 0.3, unitGrams: { cup: 158 }, defaultGrams: 200 },
  { aliases: ['sourdough bread', 'sourdough'], name: 'Sourdough bread', calories_per_100g: 250, protein_per_100g: 9, carbs_per_100g: 49, fat_per_100g: 1.5, unitGrams: { slice: 38 }, defaultGrams: 38 },
  { aliases: ['wholemeal bread', 'bread', 'toast'], name: 'Bread', calories_per_100g: 265, protein_per_100g: 9, carbs_per_100g: 49, fat_per_100g: 3.2, unitGrams: { slice: 36 }, defaultGrams: 36 },
  { aliases: ['butter'], name: 'Butter', calories_per_100g: 717, protein_per_100g: 0.9, carbs_per_100g: 0.1, fat_per_100g: 81, unitGrams: { tbsp: 14, tsp: 5 }, defaultGrams: 10 },
  { aliases: ['olive oil', 'oil'], name: 'Olive oil', calories_per_100g: 884, protein_per_100g: 0, carbs_per_100g: 0, fat_per_100g: 100, unitGrams: { tbsp: 14, tsp: 5 }, defaultGrams: 14 },
  { aliases: ['whey protein', 'protein powder', 'whey'], name: 'Whey protein', calories_per_100g: 380, protein_per_100g: 78, carbs_per_100g: 6, fat_per_100g: 5, unitGrams: { scoop: 30 }, defaultGrams: 30 },
  { aliases: ['greek yogurt', 'greek yoghurt', 'yogurt', 'yoghurt'], name: 'Greek yogurt (0%)', calories_per_100g: 59, protein_per_100g: 10, carbs_per_100g: 3.6, fat_per_100g: 0.4, unitGrams: { cup: 245, tbsp: 15 }, defaultGrams: 170 },
  { aliases: ['skyr'], name: 'Skyr', calories_per_100g: 63, protein_per_100g: 11, carbs_per_100g: 4, fat_per_100g: 0.2, defaultGrams: 170 },
  { aliases: ['almond milk'], name: 'Almond milk (unsweetened)', calories_per_100g: 15, protein_per_100g: 0.5, carbs_per_100g: 0.3, fat_per_100g: 1.2, unitGrams: { cup: 240 }, defaultGrams: 240 },
  { aliases: ['semi-skimmed milk', 'skimmed milk', 'whole milk', 'milk'], name: 'Milk (semi-skimmed)', calories_per_100g: 49, protein_per_100g: 3.5, carbs_per_100g: 4.8, fat_per_100g: 1.7, unitGrams: { cup: 240 }, defaultGrams: 200 },
  { aliases: ['bananas', 'banana'], name: 'Banana', calories_per_100g: 89, protein_per_100g: 1.1, carbs_per_100g: 22.8, fat_per_100g: 0.3, unitGrams: { unit: 118 }, defaultGrams: 118 },
  { aliases: ['apples', 'apple'], name: 'Apple', calories_per_100g: 52, protein_per_100g: 0.3, carbs_per_100g: 13.8, fat_per_100g: 0.2, unitGrams: { unit: 180 }, defaultGrams: 180 },
  { aliases: ['blueberries'], name: 'Blueberries', calories_per_100g: 57, protein_per_100g: 0.7, carbs_per_100g: 14.5, fat_per_100g: 0.3, unitGrams: { cup: 148 }, defaultGrams: 80 },
  { aliases: ['strawberries'], name: 'Strawberries', calories_per_100g: 32, protein_per_100g: 0.7, carbs_per_100g: 7.7, fat_per_100g: 0.3, unitGrams: { cup: 152 }, defaultGrams: 100 },
  { aliases: ['peanut butter'], name: 'Peanut butter', calories_per_100g: 588, protein_per_100g: 25, carbs_per_100g: 20, fat_per_100g: 50, unitGrams: { tbsp: 16, tsp: 5 }, defaultGrams: 16 },
  { aliases: ['almond butter'], name: 'Almond butter', calories_per_100g: 614, protein_per_100g: 21, carbs_per_100g: 19, fat_per_100g: 56, unitGrams: { tbsp: 16, tsp: 5 }, defaultGrams: 16 },
  { aliases: ['salmon'], name: 'Salmon', calories_per_100g: 208, protein_per_100g: 20, carbs_per_100g: 0, fat_per_100g: 13, defaultGrams: 150 },
  { aliases: ['beef mince', 'lean beef', 'ground beef'], name: 'Lean beef mince (5%)', calories_per_100g: 137, protein_per_100g: 21, carbs_per_100g: 0, fat_per_100g: 5, defaultGrams: 150 },
  { aliases: ['steak'], name: 'Sirloin steak', calories_per_100g: 206, protein_per_100g: 27, carbs_per_100g: 0, fat_per_100g: 10, defaultGrams: 200 },
  { aliases: ['tuna'], name: 'Tuna (in brine)', calories_per_100g: 116, protein_per_100g: 26, carbs_per_100g: 0, fat_per_100g: 1, defaultGrams: 120 },
  { aliases: ['cod'], name: 'Cod fillet', calories_per_100g: 82, protein_per_100g: 18, carbs_per_100g: 0, fat_per_100g: 0.7, defaultGrams: 150 },
  { aliases: ['sweet potato'], name: 'Sweet potato', calories_per_100g: 86, protein_per_100g: 1.6, carbs_per_100g: 20.1, fat_per_100g: 0.1, defaultGrams: 200 },
  { aliases: ['potatoes', 'potato'], name: 'Potato', calories_per_100g: 77, protein_per_100g: 2, carbs_per_100g: 17.5, fat_per_100g: 0.1, defaultGrams: 200 },
  { aliases: ['pasta'], name: 'Pasta (cooked)', calories_per_100g: 157, protein_per_100g: 5.8, carbs_per_100g: 30.9, fat_per_100g: 0.9, defaultGrams: 200 },
  { aliases: ['avocado'], name: 'Avocado', calories_per_100g: 160, protein_per_100g: 2, carbs_per_100g: 8.5, fat_per_100g: 14.7, unitGrams: { unit: 150 }, defaultGrams: 75 },
  { aliases: ['cottage cheese'], name: 'Cottage cheese', calories_per_100g: 98, protein_per_100g: 11, carbs_per_100g: 3.4, fat_per_100g: 4.3, defaultGrams: 150 },
  { aliases: ['cheddar cheese', 'cheddar'], name: 'Cheddar cheese', calories_per_100g: 416, protein_per_100g: 25, carbs_per_100g: 0.1, fat_per_100g: 34, defaultGrams: 30 },
  { aliases: ['rice cakes', 'rice cake'], name: 'Rice cake', calories_per_100g: 387, protein_per_100g: 8, carbs_per_100g: 81, fat_per_100g: 3, unitGrams: { cake: 9, unit: 9 }, defaultGrams: 18 },
  { aliases: ['honey'], name: 'Honey', calories_per_100g: 304, protein_per_100g: 0.3, carbs_per_100g: 82.4, fat_per_100g: 0, unitGrams: { tbsp: 21, tsp: 7 }, defaultGrams: 15 },
  { aliases: ['almonds'], name: 'Almonds', calories_per_100g: 579, protein_per_100g: 21, carbs_per_100g: 21.6, fat_per_100g: 49.9, defaultGrams: 30 },
  { aliases: ['broccoli'], name: 'Broccoli', calories_per_100g: 34, protein_per_100g: 2.8, carbs_per_100g: 6.6, fat_per_100g: 0.4, defaultGrams: 100 },
  { aliases: ['spinach'], name: 'Spinach', calories_per_100g: 23, protein_per_100g: 2.9, carbs_per_100g: 3.6, fat_per_100g: 0.4, defaultGrams: 60 },
]

const UNIT_ALIASES: Record<string, string> = {
  g: 'g',
  gram: 'g',
  grams: 'g',
  kg: 'kg',
  ml: 'ml',
  oz: 'oz',
  lb: 'lb',
  lbs: 'lb',
  scoop: 'scoop',
  scoops: 'scoop',
  slice: 'slice',
  slices: 'slice',
  tbsp: 'tbsp',
  tablespoon: 'tbsp',
  tablespoons: 'tbsp',
  tsp: 'tsp',
  teaspoon: 'tsp',
  teaspoons: 'tsp',
  cup: 'cup',
  cups: 'cup',
  cake: 'cake',
  cakes: 'cake',
  bar: 'bar',
  bars: 'bar',
  serving: 'serving',
  servings: 'serving',
}

const DEFAULT_UNIT_GRAMS: Record<string, number> = {
  scoop: 30,
  slice: 38,
  tbsp: 15,
  tsp: 5,
  cup: 240,
  cake: 9,
  bar: 60,
  serving: 100,
}

export interface SmartParserContext {
  pinnedFoods?: PinnedFood[]
  cachedFoods?: ExternalFoodItem[]
  savedFoods?: FoodItem[]
  servingPresets?: Record<string, ServingPreset[]>
}

function normalizeText(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, ' ')
}

function splitFragments(text: string): string[] {
  return text
    .split(/[,;\n+]+|\band\b/gi)
    .map((f) => f.trim())
    .filter((f) => f.length > 0)
}

interface ParsedQuantity {
  qty: number
  unit: string | null
  foodQuery: string
}

function extractQuantityAndUnit(fragment: string): ParsedQuantity {
  const clean = fragment.trim()

  // Pattern 1: leading qty + unit + food  e.g. "2 slices sourdough", "15g butter", "1.5 scoops whey"
  const leadingWithUnit = clean.match(
    /^(\d+(?:\.\d+)?)\s*(grams?|kg|ml|oz|lbs?|scoops?|slices?|tbsp|tablespoons?|tsp|teaspoons?|cups?|cakes?|bars?|servings?|g)\b\s*(?:of\s+)?(.+)$/i
  )
  if (leadingWithUnit) {
    return {
      qty: parseFloat(leadingWithUnit[1]),
      unit: UNIT_ALIASES[leadingWithUnit[2].toLowerCase()] ?? leadingWithUnit[2].toLowerCase(),
      foodQuery: leadingWithUnit[3].trim(),
    }
  }

  // Pattern 2: trailing qty + unit  e.g. "chicken breast 180g", "jasmine rice 200 g"
  const trailingWithUnit = clean.match(
    /^(.+?)\s+(\d+(?:\.\d+)?)\s*(grams?|kg|ml|oz|lbs?|scoops?|slices?|tbsp|tablespoons?|tsp|teaspoons?|cups?|cakes?|bars?|servings?|g)\b$/i
  )
  if (trailingWithUnit) {
    return {
      qty: parseFloat(trailingWithUnit[2]),
      unit: UNIT_ALIASES[trailingWithUnit[3].toLowerCase()] ?? trailingWithUnit[3].toLowerCase(),
      foodQuery: trailingWithUnit[1].trim(),
    }
  }

  // Pattern 3: leading bare count  e.g. "2 eggs", "1 banana"
  const leadingCount = clean.match(/^(\d+(?:\.\d+)?)\s+(.+)$/)
  if (leadingCount) {
    return {
      qty: parseFloat(leadingCount[1]),
      unit: 'unit',
      foodQuery: leadingCount[2].trim(),
    }
  }

  return {
    qty: 1,
    unit: null,
    foodQuery: clean,
  }
}

function resolveGrams(
  qty: number,
  unit: string | null,
  presets: ServingPreset[] | undefined,
  defaultServingG: number | undefined,
  builtinUnits: Record<string, number> | undefined,
  fallbackGrams: number
): number {
  const safeQty = !isNaN(qty) && qty > 0 ? qty : 1

  if (unit === 'g' || unit === 'ml') return Math.round(safeQty * 10) / 10
  if (unit === 'kg') return Math.round(safeQty * 1000 * 10) / 10
  if (unit === 'oz') return Math.round(safeQty * 28.3495 * 10) / 10
  if (unit === 'lb') return Math.round(safeQty * 453.592 * 10) / 10

  // Check custom serving presets first (e.g. label "1 scoop" or "scoop")
  if (unit && presets && presets.length > 0) {
    const matchedPreset = presets.find((p) => p.label.toLowerCase().includes(unit))
    if (matchedPreset && matchedPreset.grams > 0) {
      return Math.round(safeQty * matchedPreset.grams * 10) / 10
    }
  }

  if (unit && builtinUnits && builtinUnits[unit]) {
    return Math.round(safeQty * builtinUnits[unit] * 10) / 10
  }

  if (unit && unit !== 'unit' && DEFAULT_UNIT_GRAMS[unit]) {
    return Math.round(safeQty * DEFAULT_UNIT_GRAMS[unit] * 10) / 10
  }

  if (unit === 'unit') {
    return Math.round(safeQty * (defaultServingG || fallbackGrams) * 10) / 10
  }

  return Math.round((defaultServingG || fallbackGrams) * 10) / 10
}

function matchesQuery(candidateName: string, query: string): boolean {
  const cand = normalizeText(candidateName)
  const q = normalizeText(query)
  if (!cand || !q) return false
  if (cand === q) return true
  if (cand.includes(q)) return true
  const words = q.split(' ').filter((w) => w.length >= 3)
  if (words.length > 0 && words.every((w) => cand.includes(w))) return true
  // Singularize trailing 's' fallback (e.g. "eggs" -> "egg")
  if (q.endsWith('s') && cand.includes(q.slice(0, -1))) return true
  return false
}

function makeEntry(
  idx: number,
  name: string,
  grams: number,
  per100g: { calories: number; protein_g: number; carbs_g: number; fat_g: number },
  matchedFrom: ParsedMealEntry['matchedFrom'],
  originalFragment: string,
  extra?: { food_item_id?: string; barcode?: string }
): ParsedMealEntry {
  const scaled = scaleMacros(per100g, grams)
  return {
    id: `smart-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    grams,
    calories: scaled.calories,
    protein_g: scaled.protein_g,
    carbs_g: scaled.carbs_g,
    fat_g: scaled.fat_g,
    calories_per_100g: per100g.calories,
    protein_per_100g: per100g.protein_g,
    carbs_per_100g: per100g.carbs_g,
    fat_per_100g: per100g.fat_g,
    food_item_id: extra?.food_item_id,
    barcode: extra?.barcode,
    matchedFrom,
    originalFragment,
  }
}

/**
 * Offline deterministic natural language parser.
 * Precedence: pinned foods (+ custom serving presets) -> saved/cached foods -> built-in staples -> unmatched.
 */
export function parseSmartMealTextLocal(
  text: string,
  context: SmartParserContext = {}
): ParsedMealEntry[] {
  const fragments = splitFragments(text)
  if (fragments.length === 0) return []

  const pinned = context.pinnedFoods ?? []
  const saved = context.savedFoods ?? []
  const cached = context.cachedFoods ?? []
  const presetsMap = context.servingPresets ?? {}

  return fragments.map((fragment, idx) => {
    const { qty, unit, foodQuery } = extractQuantityAndUnit(fragment)
    const qNorm = normalizeText(foodQuery)

    // 1. Pinned foods (highest priority)
    const pinnedMatch = pinned.find((f) => matchesQuery(f.name, qNorm))
    if (pinnedMatch) {
      const foodKey = pinnedMatch.key || getFoodKey(pinnedMatch)
      const presets = presetsMap[foodKey]
      const grams = resolveGrams(qty, unit, presets, pinnedMatch.default_serving_g, undefined, 100)
      return makeEntry(
        idx,
        pinnedMatch.name,
        grams,
        {
          calories: pinnedMatch.calories_per_100g,
          protein_g: pinnedMatch.protein_per_100g,
          carbs_g: pinnedMatch.carbs_per_100g ?? 0,
          fat_g: pinnedMatch.fat_per_100g ?? 0,
        },
        'pinned',
        fragment,
        { food_item_id: pinnedMatch.id, barcode: pinnedMatch.barcode }
      )
    }

    // 2. Saved local/PB foods or cached OFF foods
    const savedMatch = saved.find((f) => matchesQuery(f.name, qNorm))
    if (savedMatch) {
      const presets = presetsMap[getFoodKey(savedMatch)]
      const grams = resolveGrams(qty, unit, presets, savedMatch.default_serving_g, undefined, 100)
      return makeEntry(
        idx,
        savedMatch.name,
        grams,
        {
          calories: savedMatch.calories_per_100g,
          protein_g: savedMatch.protein_per_100g,
          carbs_g: savedMatch.carbs_per_100g ?? 0,
          fat_g: savedMatch.fat_per_100g ?? 0,
        },
        'cached',
        fragment,
        { food_item_id: savedMatch.id, barcode: savedMatch.barcode }
      )
    }

    const cachedMatch = cached.find((f) => matchesQuery(f.name, qNorm))
    if (cachedMatch) {
      const presets = presetsMap[getFoodKey(cachedMatch)]
      const grams = resolveGrams(qty, unit, presets, cachedMatch.default_serving_g, undefined, 100)
      return makeEntry(
        idx,
        cachedMatch.name,
        grams,
        {
          calories: cachedMatch.calories_per_100g,
          protein_g: cachedMatch.protein_per_100g,
          carbs_g: cachedMatch.carbs_per_100g ?? 0,
          fat_g: cachedMatch.fat_per_100g ?? 0,
        },
        'cached',
        fragment,
        { barcode: cachedMatch.barcode }
      )
    }

    // 3. Built-in staples dictionary
    const builtinMatch = BUILTIN_FOODS.find((item) =>
      item.aliases.some((alias) => qNorm === alias || qNorm.includes(alias) || alias.includes(qNorm))
    )
    if (builtinMatch) {
      const grams = resolveGrams(
        qty,
        unit,
        undefined,
        builtinMatch.defaultGrams,
        builtinMatch.unitGrams,
        builtinMatch.defaultGrams
      )
      return makeEntry(
        idx,
        builtinMatch.name,
        grams,
        {
          calories: builtinMatch.calories_per_100g,
          protein_g: builtinMatch.protein_per_100g,
          carbs_g: builtinMatch.carbs_per_100g,
          fat_g: builtinMatch.fat_per_100g,
        },
        'builtin',
        fragment
      )
    }

    // 4. Unmatched fallback — keep parsed grams and zero macros for manual review
    const displayName = foodQuery.charAt(0).toUpperCase() + foodQuery.slice(1)
    const fallbackGrams = resolveGrams(qty, unit, undefined, 100, undefined, 100)
    return makeEntry(
      idx,
      displayName,
      fallbackGrams,
      { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
      'unmatched',
      fragment
    )
  })
}

export interface SmartParseOptions {
  endpoint?: string
  apiKey?: string
  context?: SmartParserContext
  fetcher?: typeof fetch
}

export interface SmartParseResult {
  items: ParsedMealEntry[]
  source: 'llm' | 'local'
  warning?: string
}

function resolveEndpoint(explicit?: string): string | undefined {
  if (explicit && explicit.trim()) return explicit.trim()
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(SMART_PARSER_ENDPOINT_KEY)
      if (stored && stored.trim()) return stored.trim()
    } catch {
      // Ignore storage access errors
    }
  }
  const envUrl = process.env.NEXT_PUBLIC_SMART_PARSER_URL
  return envUrl && envUrl.trim() ? envUrl.trim() : undefined
}

function resolveApiKey(explicit?: string): string | undefined {
  if (explicit && explicit.trim()) return explicit.trim()
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(SMART_PARSER_API_KEY)
      if (stored && stored.trim()) return stored.trim()
    } catch {
      // Ignore storage access errors
    }
  }
  return undefined
}

/**
 * Parses natural language meal text via optional configurable LLM endpoint,
 * gracefully falling back to parseSmartMealTextLocal on missing config or failure.
 */
export async function parseSmartMealText(
  text: string,
  options: SmartParseOptions = {}
): Promise<SmartParseResult> {
  const endpoint = resolveEndpoint(options.endpoint)
  const apiKey = resolveApiKey(options.apiKey)
  const fetchFn =
    options.fetcher ??
    (typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch.bind(window)
      : typeof fetch === 'function'
      ? fetch
      : undefined)

  if (!endpoint || !fetchFn) {
    return {
      items: parseSmartMealTextLocal(text, options.context),
      source: 'local',
    }
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text }),
      signal: controller.signal,
    })
    clearTimeout(timer)

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }

    const data = (await res.json()) as { items?: Array<Partial<ParsedMealEntry>> }
    if (!Array.isArray(data?.items) || data.items.length === 0) {
      throw new Error('Invalid response shape')
    }

    const items: ParsedMealEntry[] = data.items.map((raw, idx) => {
      const grams = typeof raw.grams === 'number' && raw.grams > 0 ? raw.grams : 100
      const calories = typeof raw.calories === 'number' && raw.calories >= 0 ? raw.calories : 0
      const protein_g = typeof raw.protein_g === 'number' && raw.protein_g >= 0 ? raw.protein_g : 0
      const carbs_g = typeof raw.carbs_g === 'number' && raw.carbs_g >= 0 ? raw.carbs_g : 0
      const fat_g = typeof raw.fat_g === 'number' && raw.fat_g >= 0 ? raw.fat_g : 0
      const factor = 100 / grams
      return {
        id: `llm-${Date.now()}-${idx}`,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `Item ${idx + 1}`,
        grams,
        calories: Math.round(calories * 10) / 10,
        protein_g: Math.round(protein_g * 10) / 10,
        carbs_g: Math.round(carbs_g * 10) / 10,
        fat_g: Math.round(fat_g * 10) / 10,
        calories_per_100g: Math.round(calories * factor * 10) / 10,
        protein_per_100g: Math.round(protein_g * factor * 10) / 10,
        carbs_per_100g: Math.round(carbs_g * factor * 10) / 10,
        fat_per_100g: Math.round(fat_g * factor * 10) / 10,
        matchedFrom: 'llm',
        originalFragment: raw.originalFragment || text,
      }
    })

    return { items, source: 'llm' }
  } catch {
    return {
      items: parseSmartMealTextLocal(text, options.context),
      source: 'local',
      warning: 'AI endpoint unavailable — parsed offline with local matcher.',
    }
  }
}
