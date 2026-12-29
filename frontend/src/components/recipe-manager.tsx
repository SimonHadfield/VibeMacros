'use client'

import { useState, useEffect, useMemo } from 'react'
import { pb, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { FoodItem, MealLog, Recipe, RecipeIngredient } from '@/lib/types'
import {
  getRecipes,
  saveRecipe,
  deleteRecipe,
  calculateRecipeTotals,
  calculateRecipePer100g,
  calculateRecipeServingMacros,
  getDefaultRecipeServingGrams,
  syncRecipeToPocketBase,
  deleteRecipeFromPocketBase,
} from '@/lib/recipes'
import { getPinnedFoods } from '@/lib/food-favorites'
import { getRecentCachedOffFoods } from '@/lib/open-food-facts'

const MEAL_SLOTS: MealLog['meal_slot'][] = [
  'breakfast', 'lunch', 'dinner', 'snack', 'pre_workout', 'post_workout',
]

const MEAL_SLOT_LABELS: Record<MealLog['meal_slot'], string> = {
  breakfast:    'Breakfast',
  lunch:        'Lunch',
  dinner:       'Dinner',
  snack:        'Snack',
  pre_workout:  'Pre-Workout',
  post_workout: 'Post-Workout',
}

export interface RecipeLogFoodPayload {
  name: string
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
  default_serving_g: number
  serving_label?: string
  source: 'manual'
}

interface RecipeManagerProps {
  defaultSlot: MealLog['meal_slot']
  onLogRecipe: (food: RecipeLogFoodPayload, grams: number, slot: MealLog['meal_slot']) => Promise<void>
  isLogging?: boolean
}

export function RecipeManager({ defaultSlot, onLogRecipe, isLogging = false }: RecipeManagerProps) {
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null)

  // Editor form state
  const [name, setName] = useState('')
  const [cookedWeight, setCookedWeight] = useState('')
  const [servingsCount, setServingsCount] = useState('')
  const [notes, setNotes] = useState('')
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([])
  const [formError, setFormError] = useState<string | null>(null)

  // Ingredient adder state
  const [ingQuery, setIngQuery] = useState('')
  const [manualOpen, setManualOpen] = useState(false)
  const [mName, setMName] = useState('')
  const [mGrams, setMGrams] = useState('100')
  const [mCal, setMCal] = useState('')
  const [mProt, setMProt] = useState('')
  const [mCarbs, setMCarbs] = useState('')
  const [mFat, setMFat] = useState('')

  // Inline recipe logging panel state
  const [loggingRecipeId, setLoggingRecipeId] = useState<string | null>(null)
  const [logGrams, setLogGrams] = useState('')
  const [logSlot, setLogSlot] = useState<MealLog['meal_slot']>(defaultSlot)

  useEffect(() => {
    setLogSlot(defaultSlot)
  }, [defaultSlot])

  useEffect(() => {
    setRecipes(getRecipes())
  }, [])

  // Aggregate searchable ingredients from pinned, guest/local food items, and cached OFF foods
  const quickSources = useMemo(() => {
    const pinned = getPinnedFoods()
    const cachedOff = getRecentCachedOffFoods(30)
    const guestFoods: FoodItem[] = typeof window !== 'undefined' ? localStore.getFoodItems() : []

    const byName = new Map<string, {
      name: string
      brand?: string
      food_item_id?: string
      barcode?: string
      calories_per_100g: number
      protein_per_100g: number
      carbs_per_100g: number
      fat_per_100g: number
      default_serving_g?: number
      sourceTag: string
    }>()

    for (const p of pinned) {
      const k = p.barcode ? `bc:${p.barcode}` : `nm:${p.name.toLowerCase().trim()}`
      byName.set(k, {
        name: p.name,
        brand: p.brand,
        food_item_id: p.id,
        barcode: p.barcode,
        calories_per_100g: p.calories_per_100g,
        protein_per_100g: p.protein_per_100g,
        carbs_per_100g: p.carbs_per_100g ?? 0,
        fat_per_100g: p.fat_per_100g ?? 0,
        default_serving_g: p.default_serving_g,
        sourceTag: 'Pinned',
      })
    }

    for (const f of guestFoods) {
      const k = f.barcode ? `bc:${f.barcode}` : `nm:${f.name.toLowerCase().trim()}`
      if (!byName.has(k)) {
        byName.set(k, {
          name: f.name,
          brand: f.brand,
          food_item_id: f.id,
          barcode: f.barcode,
          calories_per_100g: f.calories_per_100g,
          protein_per_100g: f.protein_per_100g,
          carbs_per_100g: f.carbs_per_100g ?? 0,
          fat_per_100g: f.fat_per_100g ?? 0,
          default_serving_g: f.default_serving_g,
          sourceTag: 'Saved',
        })
      }
    }

    for (const c of cachedOff) {
      const k = c.barcode ? `bc:${c.barcode}` : `nm:${c.name.toLowerCase().trim()}`
      if (!byName.has(k)) {
        byName.set(k, {
          name: c.name,
          brand: c.brand,
          barcode: c.barcode,
          calories_per_100g: c.calories_per_100g,
          protein_per_100g: c.protein_per_100g,
          carbs_per_100g: c.carbs_per_100g ?? 0,
          fat_per_100g: c.fat_per_100g ?? 0,
          default_serving_g: c.default_serving_g,
          sourceTag: 'Cached',
        })
      }
    }

    return [...byName.values()]
  }, [editorOpen])

  const filteredSources = useMemo(() => {
    const q = ingQuery.trim().toLowerCase()
    if (!q) return quickSources.slice(0, 8)
    return quickSources
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.brand && s.brand.toLowerCase().includes(q))
      )
      .slice(0, 10)
  }, [ingQuery, quickSources])

  const liveTotals = useMemo(() => calculateRecipeTotals(ingredients), [ingredients])
  const livePer100g = useMemo(() => {
    const cw = parseFloat(cookedWeight)
    return calculateRecipePer100g({
      ingredients,
      cooked_weight_g: !isNaN(cw) && cw > 0 ? cw : undefined,
    })
  }, [ingredients, cookedWeight])

  function resetEditor() {
    setEditingRecipeId(null)
    setName('')
    setCookedWeight('')
    setServingsCount('')
    setNotes('')
    setIngredients([])
    setIngQuery('')
    setManualOpen(false)
    setMName('')
    setMGrams('100')
    setMCal('')
    setMProt('')
    setMCarbs('')
    setMFat('')
    setFormError(null)
  }

  function openNewEditor() {
    resetEditor()
    setEditorOpen(true)
  }

  function openEditEditor(recipe: Recipe) {
    setEditingRecipeId(recipe.id)
    setName(recipe.name)
    setCookedWeight(recipe.cooked_weight_g ? String(recipe.cooked_weight_g) : '')
    setServingsCount(recipe.servings_count ? String(recipe.servings_count) : '')
    setNotes(recipe.notes ?? '')
    setIngredients([...recipe.ingredients])
    setFormError(null)
    setEditorOpen(true)
  }

  function addSourceIngredient(src: (typeof quickSources)[number]) {
    const ing: RecipeIngredient = {
      id: `ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: src.name,
      brand: src.brand,
      food_item_id: src.food_item_id,
      barcode: src.barcode,
      grams: src.default_serving_g && src.default_serving_g > 0 ? src.default_serving_g : 100,
      calories_per_100g: src.calories_per_100g,
      protein_per_100g: src.protein_per_100g,
      carbs_per_100g: src.carbs_per_100g,
      fat_per_100g: src.fat_per_100g,
    }
    setIngredients((prev) => [...prev, ing])
    setIngQuery('')
  }

  function addManualIngredient() {
    const g = parseFloat(mGrams)
    const cal = parseFloat(mCal)
    const prot = parseFloat(mProt)
    const carbs = mCarbs.trim() ? parseFloat(mCarbs) : 0
    const fat = mFat.trim() ? parseFloat(mFat) : 0
    if (!mName.trim() || isNaN(g) || g <= 0 || isNaN(cal) || isNaN(prot)) {
      setFormError('Enter ingredient name, grams, calories, and protein (per 100g).')
      return
    }
    const ing: RecipeIngredient = {
      id: `ing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: mName.trim(),
      grams: g,
      calories_per_100g: cal,
      protein_per_100g: prot,
      carbs_per_100g: isNaN(carbs) ? 0 : carbs,
      fat_per_100g: isNaN(fat) ? 0 : fat,
    }
    setIngredients((prev) => [...prev, ing])
    setMName('')
    setMGrams('100')
    setMCal('')
    setMProt('')
    setMCarbs('')
    setMFat('')
    setManualOpen(false)
    setFormError(null)
  }

  async function handleSaveRecipe() {
    if (!name.trim()) {
      setFormError('Recipe name is required.')
      return
    }
    if (ingredients.length === 0) {
      setFormError('Add at least one ingredient.')
      return
    }

    const cw = cookedWeight.trim() ? parseFloat(cookedWeight) : undefined
    const sc = servingsCount.trim() ? parseFloat(servingsCount) : undefined
    const userId = pb.authStore.model?.id || GUEST_USER_ID
    const nowIso = new Date().toISOString()

    const existing = editingRecipeId ? recipes.find((r) => r.id === editingRecipeId) : undefined
    const recipe: Recipe = {
      id: editingRecipeId || `recipe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user: existing?.user || userId,
      name: name.trim(),
      ingredients,
      raw_total_weight_g: liveTotals.raw_weight_g,
      cooked_weight_g: cw && !isNaN(cw) && cw > 0 ? cw : undefined,
      servings_count: sc && !isNaN(sc) && sc > 0 ? sc : undefined,
      notes: notes.trim() || undefined,
      created: existing?.created || nowIso,
      updated: nowIso,
    }

    const saved = saveRecipe(recipe)
    setRecipes(getRecipes())
    setEditorOpen(false)
    resetEditor()

    // Non-blocking best-effort PocketBase sync
    if (!localStore.isGuestMode() && pb.authStore.isValid) {
      void syncRecipeToPocketBase(pb, saved)
    }
  }

  function handleDeleteRecipe(id: string) {
    deleteRecipe(id)
    if (loggingRecipeId === id) setLoggingRecipeId(null)
    setRecipes(getRecipes())
    if (!localStore.isGuestMode() && pb.authStore.isValid) {
      void deleteRecipeFromPocketBase(pb, id)
    }
  }

  function openLogPanel(recipe: Recipe) {
    if (loggingRecipeId === recipe.id) {
      setLoggingRecipeId(null)
      return
    }
    setLoggingRecipeId(recipe.id)
    setLogGrams(String(getDefaultRecipeServingGrams(recipe)))
    setLogSlot(defaultSlot)
  }

  // ── Editor View ──
  if (editorOpen) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 style={{ color: 'var(--text-primary)' }} className="text-base font-bold">
            {editingRecipeId ? 'Edit Recipe' : 'New Recipe'}
          </h2>
          <button
            type="button"
            onClick={() => {
              setEditorOpen(false)
              resetEditor()
            }}
            style={{ color: 'var(--text-muted)' }}
            className="text-sm"
          >
            Cancel
          </button>
        </div>

        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Recipe name (e.g. Turkey Chilli, Overnight Oats)"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-full rounded-xl px-4 py-3 text-sm outline-none"
        />

        {/* Cooked weight & servings */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="recipe-cooked-g"
              style={{ color: 'var(--text-muted)' }}
              className="block text-[11px] uppercase tracking-wider font-medium mb-1"
            >
              Total Cooked (g)
            </label>
            <input
              id="recipe-cooked-g"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="0"
              value={cookedWeight}
              onChange={(e) => setCookedWeight(e.target.value)}
              placeholder={liveTotals.raw_weight_g > 0 ? String(liveTotals.raw_weight_g) : 'optional'}
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-full rounded-xl px-3 py-2.5 text-sm outline-none tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="recipe-servings"
              style={{ color: 'var(--text-muted)' }}
              className="block text-[11px] uppercase tracking-wider font-medium mb-1"
            >
              Servings (opt)
            </label>
            <input
              id="recipe-servings"
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={servingsCount}
              onChange={(e) => setServingsCount(e.target.value)}
              placeholder="e.g. 4"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-full rounded-xl px-3 py-2.5 text-sm outline-none tabular-nums"
            />
          </div>
        </div>

        {/* Live Raw vs Cooked summary */}
        {ingredients.length > 0 && (
          <div className="vm-card px-4 py-3 flex items-center justify-between text-xs gap-2">
            <div>
              <p style={{ color: 'var(--text-muted)' }}>
                Raw: <span style={{ color: 'var(--text-primary)' }} className="font-semibold tabular-nums">{liveTotals.raw_weight_g}g</span>
                {' · '}
                Using: <span style={{ color: 'var(--accent)' }} className="font-semibold tabular-nums">{livePer100g.effective_total_weight_g}g</span>
              </p>
              <p style={{ color: 'var(--text-muted)' }} className="mt-0.5 tabular-nums">
                Total: {Math.round(liveTotals.calories)} kcal · {Math.round(liveTotals.protein_g)}g P · {Math.round(liveTotals.carbs_g)}g C · {Math.round(liveTotals.fat_g)}g F
              </p>
            </div>
            <div className="text-right shrink-0 tabular-nums">
              <p style={{ color: 'var(--macro-protein)' }} className="font-bold">
                {livePer100g.protein_per_100g}g P
              </p>
              <p style={{ color: 'var(--text-muted)' }}>
                {livePer100g.calories_per_100g} kcal/100g
              </p>
            </div>
          </div>
        )}

        {/* Current ingredients */}
        {ingredients.length > 0 && (
          <div className="vm-card overflow-hidden">
            {ingredients.map((ing, idx) => (
              <div
                key={ing.id}
                style={idx < ingredients.length - 1 ? { borderBottom: '1px solid var(--border)' } : undefined}
                className="flex items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium truncate">
                    {ing.name}
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-[11px] tabular-nums">
                    {ing.calories_per_100g} kcal · {ing.protein_per_100g}g P /100g
                  </p>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min="0"
                  value={ing.grams}
                  onChange={(e) => {
                    const g = parseFloat(e.target.value)
                    setIngredients((prev) =>
                      prev.map((item) =>
                        item.id === ing.id ? { ...item, grams: isNaN(g) ? 0 : g } : item
                      )
                    )
                  }}
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-primary)',
                  }}
                  className="w-20 rounded-lg px-2 py-1 text-xs text-center tabular-nums"
                  aria-label={`Grams for ${ing.name}`}
                />
                <span style={{ color: 'var(--text-muted)' }} className="text-xs">g</span>
                <button
                  type="button"
                  onClick={() => setIngredients((prev) => prev.filter((item) => item.id !== ing.id))}
                  style={{ color: 'var(--text-muted)' }}
                  className="text-xs px-1.5"
                  aria-label={`Remove ${ing.name}`}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Ingredient picker */}
        <div className="vm-card p-3">
          <div className="flex items-center justify-between mb-2">
            <p style={{ color: 'var(--text-muted)' }} className="text-xs font-semibold uppercase tracking-wider">
              Add Ingredient
            </p>
            <button
              type="button"
              onClick={() => setManualOpen((o) => !o)}
              style={{ color: 'var(--accent)' }}
              className="text-xs font-semibold"
            >
              {manualOpen ? 'Pick from saved' : '+ Manual macros'}
            </button>
          </div>

          {manualOpen ? (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="Ingredient name"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
                className="w-full rounded-lg px-3 py-2 text-xs outline-none"
              />
              <div className="grid grid-cols-3 gap-2">
                {[
                  { placeholder: 'Grams', val: mGrams, set: setMGrams },
                  { placeholder: 'kcal/100g', val: mCal, set: setMCal },
                  { placeholder: 'P g/100g', val: mProt, set: setMProt },
                  { placeholder: 'C g/100g', val: mCarbs, set: setMCarbs },
                  { placeholder: 'F g/100g', val: mFat, set: setMFat },
                ].map(({ placeholder, val, set }) => (
                  <input
                    key={placeholder}
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="0"
                    value={val}
                    onChange={(e) => set(e.target.value)}
                    placeholder={placeholder}
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                    className="rounded-lg px-2 py-2 text-xs outline-none tabular-nums"
                  />
                ))}
                <button
                  type="button"
                  onClick={addManualIngredient}
                  style={{ backgroundColor: 'var(--accent)' }}
                  className="rounded-lg py-2 text-xs font-semibold text-white"
                >
                  Add
                </button>
              </div>
            </div>
          ) : (
            <>
              <input
                type="text"
                value={ingQuery}
                onChange={(e) => setIngQuery(e.target.value)}
                placeholder="Filter pinned, saved & cached foods…"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
                className="w-full rounded-lg px-3 py-2 text-xs outline-none mb-2"
              />
              {filteredSources.length === 0 ? (
                <p style={{ color: 'var(--text-muted)' }} className="text-xs py-2 text-center">
                  No matching saved foods — tap &ldquo;+ Manual macros&rdquo; above.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
                  {filteredSources.map((src, idx) => (
                    <button
                      key={`${src.barcode || src.name}-${idx}`}
                      type="button"
                      onClick={() => addSourceIngredient(src)}
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                      }}
                      className="flex items-center justify-between px-3 py-2 rounded-lg text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <p style={{ color: 'var(--text-primary)' }} className="text-xs font-medium truncate">
                          {src.name}
                        </p>
                        <p style={{ color: 'var(--text-muted)' }} className="text-[10px] truncate">
                          {src.sourceTag} · {src.calories_per_100g} kcal · {src.protein_per_100g}g P/100g
                        </p>
                      </div>
                      <span style={{ color: 'var(--accent)' }} className="text-xs font-bold ml-2 shrink-0">
                        + Add
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional notes (e.g. weigh raw before simmering)"
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />

        {formError && (
          <p
            style={{ color: '#ef4444', backgroundColor: 'var(--bg-card)', border: '1px solid #ef4444' }}
            className="text-xs rounded-xl px-3 py-2"
          >
            {formError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSaveRecipe}
          style={{ backgroundColor: 'var(--accent)' }}
          className="vm-btn w-full py-3.5 text-sm font-semibold text-white"
        >
          {editingRecipeId ? 'Update Recipe' : 'Save Recipe'}
        </button>
      </div>
    )
  }

  // ── Recipe List View ──
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <p style={{ color: 'var(--text-muted)' }} className="text-xs font-semibold uppercase tracking-wider">
          Saved Recipes ({recipes.length})
        </p>
        <button
          type="button"
          onClick={openNewEditor}
          style={{ backgroundColor: 'var(--accent)' }}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold text-white"
        >
          + New Recipe
        </button>
      </div>

      {recipes.length === 0 ? (
        <div
          style={{ color: 'var(--text-muted)' }}
          className="vm-card p-6 text-sm text-center"
        >
          No saved recipes yet — build one with raw-to-cooked weights for fast macro logging.
        </div>
      ) : (
        recipes.map((recipe) => {
          const per100 = calculateRecipePer100g(recipe)
          const isOpen = loggingRecipeId === recipe.id
          const parsedG = parseFloat(logGrams)
          const validG = !isNaN(parsedG) && parsedG > 0
          const preview = validG ? calculateRecipeServingMacros(recipe, parsedG) : null
          const defaultServingG = getDefaultRecipeServingGrams(recipe)

          return (
            <div key={recipe.id} className="vm-card overflow-hidden">
              <div className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p style={{ color: 'var(--text-primary)' }} className="text-sm font-semibold truncate">
                    {recipe.name}
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5 tabular-nums">
                    {per100.protein_per_100g}g P · {per100.calories_per_100g} kcal /100g
                    {recipe.cooked_weight_g
                      ? ` (cooked ${recipe.cooked_weight_g}g)`
                      : ` (raw ${recipe.raw_total_weight_g}g)`}
                  </p>
                  <p style={{ color: 'var(--text-muted)' }} className="text-[11px] mt-0.5">
                    {recipe.ingredients.length} ingredients
                    {recipe.servings_count ? ` · ${recipe.servings_count} servings (${defaultServingG}g ea)` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openLogPanel(recipe)}
                    style={{ backgroundColor: 'var(--accent)' }}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {isOpen ? 'Close' : 'Log'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditEditor(recipe)}
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-primary)',
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-medium"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRecipe(recipe.id)}
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-muted)',
                    }}
                    className="rounded-lg px-2 py-1.5 text-xs"
                    aria-label={`Delete ${recipe.name}`}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {isOpen && (
                <div
                  style={{ borderTop: '1px solid var(--border)', backgroundColor: 'var(--bg-secondary)' }}
                  className="p-4"
                >
                  <div className="flex items-center gap-2 mb-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min="0"
                      value={logGrams}
                      onChange={(e) => setLogGrams(e.target.value)}
                      style={{
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                      }}
                      className="w-28 rounded-lg px-3 py-2 text-sm text-center outline-none tabular-nums"
                    />
                    <span style={{ color: 'var(--text-muted)' }} className="text-xs">
                      grams
                    </span>
                    {recipe.servings_count && recipe.servings_count > 0 && (
                      <button
                        type="button"
                        onClick={() => setLogGrams(String(defaultServingG))}
                        style={{
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          color: 'var(--accent)',
                        }}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold ml-auto"
                      >
                        1 serving ({defaultServingG}g)
                      </button>
                    )}
                  </div>

                  {preview && (
                    <div className="grid grid-cols-4 gap-2 my-3 text-center tabular-nums">
                      <div>
                        <p style={{ color: 'var(--macro-protein)' }} className="text-sm font-bold">{preview.protein_g}g</p>
                        <p style={{ color: 'var(--text-muted)' }} className="text-[10px]">Protein</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-primary)' }} className="text-sm font-bold">{Math.round(preview.calories)}</p>
                        <p style={{ color: 'var(--text-muted)' }} className="text-[10px]">kcal</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-primary)' }} className="text-sm font-bold">{preview.carbs_g}g</p>
                        <p style={{ color: 'var(--text-muted)' }} className="text-[10px]">Carbs</p>
                      </div>
                      <div>
                        <p style={{ color: 'var(--text-primary)' }} className="text-sm font-bold">{preview.fat_g}g</p>
                        <p style={{ color: 'var(--text-muted)' }} className="text-[10px]">Fat</p>
                      </div>
                    </div>
                  )}

                  <div className="flex gap-1.5 overflow-x-auto pb-1 mb-3">
                    {MEAL_SLOTS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setLogSlot(s)}
                        style={
                          logSlot === s
                            ? { backgroundColor: 'var(--accent)', color: '#fff' }
                            : {
                                backgroundColor: 'var(--bg-card)',
                                border: '1px solid var(--border)',
                                color: 'var(--text-muted)',
                              }
                        }
                        className="rounded-full px-3 py-1.5 text-xs font-medium shrink-0"
                      >
                        {MEAL_SLOT_LABELS[s]}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={!validG || isLogging}
                    onClick={() =>
                      validG &&
                      onLogRecipe(
                        {
                          name: recipe.name,
                          calories_per_100g: per100.calories_per_100g,
                          protein_per_100g: per100.protein_per_100g,
                          carbs_per_100g: per100.carbs_per_100g,
                          fat_per_100g: per100.fat_per_100g,
                          default_serving_g: defaultServingG,
                          serving_label: recipe.cooked_weight_g ? 'Cooked weight' : 'Raw weight',
                          source: 'manual',
                        },
                        parsedG,
                        logSlot
                      )
                    }
                    style={{
                      backgroundColor: 'var(--accent)',
                      opacity: !validG || isLogging ? 0.5 : 1,
                    }}
                    className="vm-btn w-full py-3 text-sm font-semibold text-white"
                  >
                    {isLogging ? 'Logging…' : 'Log Serving'}
                  </button>
                </div>
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
