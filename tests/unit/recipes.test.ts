// =============================================================================
// tests/unit/recipes.test.ts — Recipe raw-to-cooked scaling & storage tests
// VibeMacros
// =============================================================================

import {
  calculateRecipeTotals,
  calculateRecipePer100g,
  calculateRecipeServingMacros,
  getDefaultRecipeServingGrams,
  getRecipes,
  saveRecipe,
  deleteRecipe,
  RECIPES_STORAGE_KEY,
} from '../../frontend/src/lib/recipes'
import { localStore } from '../../frontend/src/lib/local-storage'
import type { Recipe, RecipeIngredient } from '../../frontend/src/lib/types'

function makeIngredient(overrides: Partial<RecipeIngredient>): RecipeIngredient {
  return {
    id: `ing-${Math.random().toString(36).slice(2, 6)}`,
    name: 'Ingredient',
    grams: 100,
    calories_per_100g: 100,
    protein_per_100g: 10,
    carbs_per_100g: 10,
    fat_per_100g: 2,
    ...overrides,
  }
}

describe('Recipe raw-to-cooked weight scaling', () => {
  it('lowers calorie density per 100g when dry food absorbs water (e.g. rice 200g dry -> 600g cooked)', () => {
    const ingredients = [
      makeIngredient({
        name: 'Dry Jasmine Rice',
        grams: 200,
        calories_per_100g: 360,
        protein_per_100g: 7,
        carbs_per_100g: 80,
        fat_per_100g: 0.5,
      }),
    ]

    const totals = calculateRecipeTotals(ingredients)
    expect(totals.raw_weight_g).toBe(200)
    expect(totals.calories).toBe(720)

    const per100Cooked = calculateRecipePer100g({ ingredients, cooked_weight_g: 600 })
    expect(per100Cooked.effective_total_weight_g).toBe(600)
    expect(per100Cooked.calories_per_100g).toBe(120)
    expect(per100Cooked.protein_per_100g).toBe(2.3)
    expect(per100Cooked.carbs_per_100g).toBe(26.7)
  })

  it('increases calorie density per 100g when moisture reduces during cooking (e.g. chilli 1500g raw -> 1200g cooked)', () => {
    const ingredients = [
      makeIngredient({
        name: 'Lean Beef Mince',
        grams: 500,
        calories_per_100g: 137,
        protein_per_100g: 21,
        carbs_per_100g: 0,
        fat_per_100g: 5,
      }),
      makeIngredient({
        name: 'Tomato & Beans Base',
        grams: 1000,
        calories_per_100g: 60,
        protein_per_100g: 4,
        carbs_per_100g: 10,
        fat_per_100g: 0.5,
      }),
    ]

    const totals = calculateRecipeTotals(ingredients)
    expect(totals.raw_weight_g).toBe(1500)
    expect(totals.calories).toBe(1285)
    expect(totals.protein_g).toBe(145)

    const rawPer100 = calculateRecipePer100g({ ingredients })
    const cookedPer100 = calculateRecipePer100g({ ingredients, cooked_weight_g: 1200 })

    expect(rawPer100.calories_per_100g).toBe(85.7)
    expect(cookedPer100.calories_per_100g).toBe(107.1)
    expect(cookedPer100.protein_per_100g).toBe(12.1)
  })

  it('scales decimal gram servings accurately and computes default serving weight from servings_count', () => {
    const recipe = {
      ingredients: [
        makeIngredient({ grams: 200, calories_per_100g: 200, protein_per_100g: 20, carbs_per_100g: 15, fat_per_100g: 6 }),
      ],
      cooked_weight_g: 550,
      servings_count: 4,
    }

    const defaultServing = getDefaultRecipeServingGrams(recipe)
    expect(defaultServing).toBe(137.5)

    const servingMacros = calculateRecipeServingMacros(recipe, 137.5)
    expect(servingMacros.calories).toBeCloseTo(100, 0)
    expect(servingMacros.protein_g).toBeCloseTo(10, 0)
  })
})

describe('Recipes localStorage CRUD & clearGuestData() isolation', () => {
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
    if (origWindow === undefined) delete (global as any).window
    else (global as any).window = origWindow
    if (origLocalStorage === undefined) delete (global as any).localStorage
    else (global as any).localStorage = origLocalStorage
  })

  it('saves, updates, preserves across clearGuestData(), and deletes recipes', () => {
    const recipe: Recipe = {
      id: 'rec_1',
      user: 'usr_1',
      name: 'Overnight Oats',
      ingredients: [makeIngredient({ name: 'Oats', grams: 60, calories_per_100g: 379, protein_per_100g: 13.2, carbs_per_100g: 67.7, fat_per_100g: 6.5 })],
      raw_total_weight_g: 60,
      cooked_weight_g: 250,
      servings_count: 1,
      created: '2026-12-26T00:00:00.000Z',
      updated: '2026-12-26T00:00:00.000Z',
    }

    saveRecipe(recipe)
    expect(mockStorage[RECIPES_STORAGE_KEY]).toBeDefined()
    expect(getRecipes()).toHaveLength(1)

    // Survives clearGuestData()
    localStore.clearGuestData()
    expect(getRecipes()).toHaveLength(1)

    // Update
    saveRecipe({ ...recipe, name: 'Protein Overnight Oats', cooked_weight_g: 300 })
    expect(getRecipes()).toHaveLength(1)
    expect(getRecipes()[0].name).toBe('Protein Overnight Oats')
    expect(getRecipes()[0].cooked_weight_g).toBe(300)

    // Delete
    deleteRecipe('rec_1')
    expect(getRecipes()).toHaveLength(0)
  })
})
