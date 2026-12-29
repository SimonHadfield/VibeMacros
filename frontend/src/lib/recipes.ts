// =============================================================================
// lib/recipes.ts — Saved Meals & Custom Recipes (Raw-to-Cooked Weight Scaling)
// VibeMacros
//
// Persists recipes in localStorage under a dedicated key preserved across
// clearGuestData(), with optional non-blocking PocketBase sync if a `recipes`
// collection exists.
// =============================================================================

import type { Recipe, RecipeIngredient } from './types'
import { scaleMacros } from './macros'
import type { MacroTotals } from './macros'

export const RECIPES_STORAGE_KEY = 'vibemacros_recipes'

export interface RecipeTotals {
  raw_weight_g: number
  calories: number
  protein_g: number
  carbs_g: number
  fat_g: number
}

export interface RecipePer100g {
  effective_total_weight_g: number
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
}

function round1(val: number): number {
  return Math.round(val * 10) / 10
}

/**
 * Sums raw ingredient weights and total macros across all ingredients.
 */
export function calculateRecipeTotals(ingredients: RecipeIngredient[]): RecipeTotals {
  let raw_weight_g = 0
  let calories = 0
  let protein_g = 0
  let carbs_g = 0
  let fat_g = 0

  for (const ing of ingredients) {
    const grams = typeof ing.grams === 'number' && !isNaN(ing.grams) && ing.grams > 0 ? ing.grams : 0
    raw_weight_g += grams
    const scaled = scaleMacros(
      {
        calories: ing.calories_per_100g,
        protein_g: ing.protein_per_100g,
        carbs_g: ing.carbs_per_100g,
        fat_g: ing.fat_per_100g,
      },
      grams
    )
    calories += scaled.calories
    protein_g += scaled.protein_g
    carbs_g += scaled.carbs_g
    fat_g += scaled.fat_g
  }

  return {
    raw_weight_g: round1(raw_weight_g),
    calories: round1(calories),
    protein_g: round1(protein_g),
    carbs_g: round1(carbs_g),
    fat_g: round1(fat_g),
  }
}

/**
 * Calculates macro density per 100g using cooked_weight_g when provided (> 0),
 * falling back to raw_total_weight_g.
 */
export function calculateRecipePer100g(
  recipe: Pick<Recipe, 'ingredients' | 'cooked_weight_g'>
): RecipePer100g {
  const totals = calculateRecipeTotals(recipe.ingredients)
  const effective_total_weight_g =
    typeof recipe.cooked_weight_g === 'number' && !isNaN(recipe.cooked_weight_g) && recipe.cooked_weight_g > 0
      ? recipe.cooked_weight_g
      : totals.raw_weight_g

  if (effective_total_weight_g <= 0) {
    return {
      effective_total_weight_g: 0,
      calories_per_100g: 0,
      protein_per_100g: 0,
      carbs_per_100g: 0,
      fat_per_100g: 0,
    }
  }

  const factor = 100 / effective_total_weight_g
  return {
    effective_total_weight_g: round1(effective_total_weight_g),
    calories_per_100g: round1(totals.calories * factor),
    protein_per_100g: round1(totals.protein_g * factor),
    carbs_per_100g: round1(totals.carbs_g * factor),
    fat_per_100g: round1(totals.fat_g * factor),
  }
}

/**
 * Scales recipe macros for a specific serving size in grams.
 */
export function calculateRecipeServingMacros(
  recipe: Pick<Recipe, 'ingredients' | 'cooked_weight_g' | 'servings_count'>,
  amountGrams: number
): MacroTotals {
  const per100g = calculateRecipePer100g(recipe)
  return scaleMacros(
    {
      calories: per100g.calories_per_100g,
      protein_g: per100g.protein_per_100g,
      carbs_g: per100g.carbs_per_100g,
      fat_g: per100g.fat_per_100g,
    },
    amountGrams
  )
}

/**
 * Returns default serving size in grams (per-serving when servings_count > 0,
 * else full effective weight, or 100g if empty).
 */
export function getDefaultRecipeServingGrams(
  recipe: Pick<Recipe, 'ingredients' | 'cooked_weight_g' | 'servings_count'>
): number {
  const per100g = calculateRecipePer100g(recipe)
  const effective = per100g.effective_total_weight_g
  if (effective <= 0) return 100
  if (
    typeof recipe.servings_count === 'number' &&
    !isNaN(recipe.servings_count) &&
    recipe.servings_count > 0
  ) {
    return round1(effective / recipe.servings_count)
  }
  return round1(effective)
}

function readRecipes(): Recipe[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(RECIPES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as Recipe[]) : []
  } catch {
    return []
  }
}

function writeRecipes(recipes: Recipe[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(recipes))
  } catch (err) {
    console.warn('[Recipes] Failed to save recipes:', err)
  }
}

export function getRecipes(): Recipe[] {
  return readRecipes().sort((a, b) => b.updated.localeCompare(a.updated))
}

export function saveRecipe(recipe: Recipe): Recipe {
  const rawTotal = calculateRecipeTotals(recipe.ingredients).raw_weight_g
  const normalized: Recipe = {
    ...recipe,
    raw_total_weight_g: rawTotal,
    updated: new Date().toISOString(),
    created: recipe.created || new Date().toISOString(),
  }
  const existing = readRecipes()
  const idx = existing.findIndex((r) => r.id === normalized.id)
  if (idx >= 0) {
    existing[idx] = normalized
  } else {
    existing.push(normalized)
  }
  writeRecipes(existing)
  return normalized
}

export function deleteRecipe(id: string): void {
  const filtered = readRecipes().filter((r) => r.id !== id)
  writeRecipes(filtered)
}

interface MinimalPbClient {
  collection: (name: string) => {
    getOne: (id: string) => Promise<unknown>
    update: (id: string, body: Record<string, unknown>) => Promise<unknown>
    create: (body: Record<string, unknown>) => Promise<unknown>
    delete: (id: string) => Promise<unknown>
  }
  authStore: { isValid: boolean }
}

/**
 * Best-effort sync to PocketBase `recipes` collection.
 * Returns false silently if unauthenticated, offline, or collection does not exist yet.
 */
export async function syncRecipeToPocketBase(
  pbClient: MinimalPbClient,
  recipe: Recipe
): Promise<boolean> {
  if (!pbClient.authStore.isValid) return false
  try {
    const payload: Record<string, unknown> = {
      user: recipe.user,
      name: recipe.name,
      ingredients: recipe.ingredients,
      raw_total_weight_g: recipe.raw_total_weight_g,
      cooked_weight_g: recipe.cooked_weight_g ?? null,
      servings_count: recipe.servings_count ?? null,
      notes: recipe.notes ?? '',
    }
    try {
      await pbClient.collection('recipes').getOne(recipe.id)
      await pbClient.collection('recipes').update(recipe.id, payload)
    } catch {
      await pbClient.collection('recipes').create({ ...payload, local_id: recipe.id })
    }
    return true
  } catch {
    return false
  }
}

/**
 * Best-effort delete from PocketBase `recipes` collection.
 */
export async function deleteRecipeFromPocketBase(
  pbClient: MinimalPbClient,
  recipeId: string
): Promise<boolean> {
  if (!pbClient.authStore.isValid) return false
  try {
    await pbClient.collection('recipes').delete(recipeId)
    return true
  } catch {
    return false
  }
}
