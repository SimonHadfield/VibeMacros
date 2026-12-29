'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import {
  pb,
  formatMealLogPayload,
  formatPocketBaseError,
  createRecordAllowingZeroMacros,
  buildFoodSearchFilter,
  localStore,
  fetchMealsWithCache,
  GUEST_USER_ID,
} from '@/lib/pocketbase'
import type { FoodItem, MealLog, Phase, PinnedFood, ServingPreset } from '@/lib/pocketbase'
import { getPersistedCountry } from '@/lib/theme'
import { calcMacroProgress, scaleMacros, selectDayTargets } from '@/lib/macros'
import type { MacroTotals, PhaseTargets } from '@/lib/macros'
import {
  fetchProductByBarcode,
  searchOpenFoodFacts,
  getCachedBarcodeProduct,
  cacheBarcodeProduct,
  getRecentCachedOffFoods,
  type ExternalFoodItem,
} from '@/lib/open-food-facts'
import {
  getFoodKey,
  getPinnedFoods,
  togglePinnedFood,
  getServingPresets,
  getAllServingPresets,
  addServingPreset,
  removeServingPreset,
} from '@/lib/food-favorites'
import { parseSmartMealText, type ParsedMealEntry } from '@/lib/smart-text-parser'
import { BarcodeScanner } from '@/components/barcode-scanner'
import {
  NutritionLabelScanner,
  type NutritionLabelApplyPayload,
} from '@/components/nutrition-label-scanner'
import { RecipeManager } from '@/components/recipe-manager'

// ---------------------------------------------------------------------------
// Types & helpers
// ---------------------------------------------------------------------------
type Mode = 'search' | 'recent' | 'recipes' | 'smart' | 'quick_add'

export type UnifiedFoodItem = {
  id?: string
  name: string
  brand?: string
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g?: number
  fat_per_100g?: number
  fibre_per_100g?: number
  default_serving_g?: number
  serving_label?: string
  source?: 'manual' | 'open_food_facts' | 'quick_add'
  barcode?: string
}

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

function isMealSlot(v: string | null): v is MealLog['meal_slot'] {
  return v !== null && MEAL_SLOTS.includes(v as MealLog['meal_slot'])
}

function todayDateString(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function defaultMealSlot(): MealLog['meal_slot'] {
  const total = new Date().getHours() * 60 + new Date().getMinutes()
  if (total >= 300 && total <= 630)   return 'breakfast'
  if (total >= 631 && total <= 840)   return 'lunch'
  if (total >= 841 && total <= 1080)  return 'snack'
  if (total >= 1081 && total <= 1260) return 'dinner'
  return 'snack'
}

function phaseToTargets(phase: Phase): PhaseTargets {
  return {
    training: {
      calories:  phase.train_calories,
      protein_g: phase.train_protein_g,
      carbs_g:   phase.train_carbs_g ?? null,
      fat_g:     phase.train_fat_g   ?? null,
    },
    rest: {
      calories:  phase.rest_calories,
      protein_g: phase.rest_protein_g,
      carbs_g:   phase.rest_carbs_g ?? null,
      fat_g:     phase.rest_fat_g   ?? null,
    },
  }
}

function foodToScaleInput(food: UnifiedFoodItem) {
  return {
    calories:  food.calories_per_100g,
    protein_g: food.protein_per_100g,
    carbs_g:   food.carbs_per_100g,
    fat_g:     food.fat_per_100g,
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

interface MacroPreviewProps {
  macros: MacroTotals
}
function MacroPreview({ macros }: MacroPreviewProps) {
  return (
    <div className="grid grid-cols-4 gap-2 mt-3">
      {[
        { label: 'Protein', value: `${Math.round(macros.protein_g * 10) / 10}g`, accent: true },
        { label: 'Calories', value: String(Math.round(macros.calories)), accent: false },
        { label: 'Carbs', value: `${Math.round(macros.carbs_g * 10) / 10}g`, accent: false },
        { label: 'Fat', value: `${Math.round(macros.fat_g * 10) / 10}g`, accent: false },
      ].map(({ label, value, accent }) => (
        <div key={label} className="text-center">
          <p
            style={{ color: accent ? 'var(--macro-protein)' : 'var(--text-primary)' }}
            className={`font-bold tabular-nums ${accent ? 'text-lg' : 'text-base'}`}
          >
            {value}
          </p>
          <p style={{ color: 'var(--text-muted)' }} className="text-xs mt-0.5">
            {label}
          </p>
        </div>
      ))}
    </div>
  )
}

interface ServingPanelProps {
  food: UnifiedFoodItem
  defaultSlot: MealLog['meal_slot']
  onLog: (food: UnifiedFoodItem, grams: number, slot: MealLog['meal_slot']) => Promise<void>
  isLogging: boolean
}
function ServingPanel({ food, defaultSlot, onLog, isLogging }: ServingPanelProps) {
  const foodKey = getFoodKey(food)
  const [grams, setGrams] = useState(String(food.default_serving_g ?? 100))
  const [slot, setSlot] = useState<MealLog['meal_slot']>(defaultSlot)
  const [presets, setPresets] = useState<ServingPreset[]>([])
  const [addingPreset, setAddingPreset] = useState(false)
  const [presetLabel, setPresetLabel] = useState('')
  const [presetGrams, setPresetGrams] = useState('')
  const slotRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setGrams(String(food.default_serving_g ?? 100))
    setPresets(getServingPresets(foodKey))
    setAddingPreset(false)
    setPresetLabel('')
    setPresetGrams('')
  }, [foodKey, food.default_serving_g])

  useEffect(() => {
    setSlot(defaultSlot)
  }, [defaultSlot])

  const parsedGrams = parseFloat(grams)
  const gramsValid = !isNaN(parsedGrams) && parsedGrams > 0
  const preview = gramsValid ? scaleMacros(foodToScaleInput(food), parsedGrams) : null

  function handleAddPreset() {
    const g = parseFloat(presetGrams)
    if (!presetLabel.trim() || isNaN(g) || g <= 0) return
    const next = addServingPreset(foodKey, presetLabel.trim(), g)
    setPresets(next)
    setPresetLabel('')
    setPresetGrams('')
    setAddingPreset(false)
  }

  function handleRemovePreset(id: string) {
    setPresets(removeServingPreset(foodKey, id))
  }

  const hasDefaultServingChip =
    typeof food.default_serving_g === 'number' &&
    food.default_serving_g > 0 &&
    food.default_serving_g !== 100

  return (
    <div
      style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
      className="rounded-2xl p-5 mt-2"
    >
      <div className="flex items-start justify-between gap-2 mb-1">
        <div>
          <p style={{ color: 'var(--text-primary)' }} className="font-semibold">
            {food.name}
          </p>
          {food.brand && (
            <p style={{ color: 'var(--text-muted)' }} className="text-xs">
              {food.brand}
            </p>
          )}
        </div>
        {food.source === 'open_food_facts' && (
          <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/30 shrink-0">
            Open Food Facts
          </span>
        )}
      </div>

      {food.serving_label && (
        <p style={{ color: 'var(--text-muted)' }} className="text-xs mb-3">
          Serving: {food.serving_label}
        </p>
      )}

      {/* Grams input */}
      <div className="flex items-center gap-3 mb-2.5 mt-2">
        <input
          type="number"
          inputMode="decimal"
          step="0.1"
          min="0"
          value={grams}
          onChange={(e) => setGrams(e.target.value)}
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-28 rounded-lg px-3 py-2.5 text-sm text-center outline-none tabular-nums"
        />
        <span style={{ color: 'var(--text-muted)' }} className="text-sm">
          grams
        </span>
      </div>

      {/* Serving preset chips */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2">
        <button
          type="button"
          onClick={() => setGrams('100')}
          style={{
            backgroundColor: grams === '100' ? 'var(--accent)' : 'var(--bg-card)',
            border: `1px solid ${grams === '100' ? 'var(--accent)' : 'var(--border)'}`,
            color: grams === '100' ? '#fff' : 'var(--text-muted)',
          }}
          className="rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums"
        >
          100g
        </button>

        {hasDefaultServingChip && (
          <button
            type="button"
            onClick={() => setGrams(String(food.default_serving_g))}
            style={{
              backgroundColor: grams === String(food.default_serving_g) ? 'var(--accent)' : 'var(--bg-card)',
              border: `1px solid ${grams === String(food.default_serving_g) ? 'var(--accent)' : 'var(--border)'}`,
              color: grams === String(food.default_serving_g) ? '#fff' : 'var(--text-muted)',
            }}
            className="rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums"
          >
            Serving ({food.default_serving_g}g)
          </button>
        )}

        {presets.map((p) => {
          const active = parseFloat(grams) === p.grams
          return (
            <span
              key={p.id}
              style={{
                backgroundColor: active ? 'var(--accent)' : 'var(--bg-card)',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                color: active ? '#fff' : 'var(--text-primary)',
              }}
              className="inline-flex items-center rounded-full text-[11px] font-medium overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setGrams(String(p.grams))}
                className="pl-2.5 pr-1.5 py-1 tabular-nums"
              >
                {p.label} ({p.grams}g)
              </button>
              <button
                type="button"
                onClick={() => handleRemovePreset(p.id)}
                className="pr-2 pl-0.5 py-1 opacity-70 hover:opacity-100"
                aria-label={`Remove preset ${p.label}`}
              >
                ×
              </button>
            </span>
          )
        })}

        <button
          type="button"
          onClick={() => setAddingPreset((v) => !v)}
          style={{
            border: '1px dashed var(--border)',
            color: 'var(--accent)',
          }}
          className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
        >
          {addingPreset ? 'Cancel' : '+ Preset'}
        </button>
      </div>

      {addingPreset && (
        <div className="flex items-center gap-2 mb-3">
          <input
            type="text"
            value={presetLabel}
            onChange={(e) => setPresetLabel(e.target.value)}
            placeholder="e.g. 1 scoop"
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
            className="flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs outline-none"
          />
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            min="0"
            value={presetGrams}
            onChange={(e) => setPresetGrams(e.target.value)}
            placeholder="g"
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border)',
              color: 'var(--text-primary)',
            }}
            className="w-16 rounded-lg px-2 py-1.5 text-xs text-center outline-none tabular-nums"
          />
          <button
            type="button"
            onClick={handleAddPreset}
            style={{ backgroundColor: 'var(--accent)' }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white shrink-0"
          >
            Save
          </button>
        </div>
      )}

      {preview && <MacroPreview macros={preview} />}

      {/* Meal slot selector */}
      <div ref={slotRef} className="flex gap-2 mt-4 overflow-x-auto pb-1">
        {MEAL_SLOTS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSlot(s)}
            style={
              slot === s
                ? { backgroundColor: 'var(--accent)', color: '#fff' }
                : { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }
            }
            className="rounded-full px-3 py-1.5 text-xs font-medium shrink-0 transition-colors"
          >
            {MEAL_SLOT_LABELS[s]}
          </button>
        ))}
      </div>

      {/* Log button */}
      <button
        type="button"
        onClick={() => gramsValid && onLog(food, parsedGrams, slot)}
        disabled={isLogging || !gramsValid}
        style={{
          backgroundColor: 'var(--accent)',
          opacity: isLogging || !gramsValid ? 0.5 : 1,
        }}
        className="vm-btn w-full py-3.5 text-sm font-semibold text-white mt-4 transition-opacity"
      >
        {isLogging ? 'Logging…' : 'Log It'}
      </button>
    </div>
  )
}

interface FoodListItemProps {
  food: UnifiedFoodItem
  isSelected: boolean
  isPinned: boolean
  onSelect: (food: UnifiedFoodItem) => void
  onTogglePin: (food: UnifiedFoodItem) => void
}
function FoodListItem({ food, isSelected, isPinned, onSelect, onTogglePin }: FoodListItemProps) {
  return (
    <div
      style={{
        backgroundColor: isSelected ? 'var(--bg-secondary)' : 'var(--bg-card)',
        border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
        borderRadius: 'var(--card-radius)',
      }}
      className="w-full px-3.5 py-3 flex items-center gap-2 transition-colors"
    >
      <button
        type="button"
        onClick={() => onSelect(food)}
        className="flex-1 min-w-0 flex items-center justify-between text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium truncate">
              {food.name}
            </p>
            {food.source === 'open_food_facts' && (
              <span className="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 border border-amber-500/20 shrink-0">
                OFF
              </span>
            )}
          </div>
          {food.brand && (
            <p style={{ color: 'var(--text-muted)' }} className="text-xs truncate">
              {food.brand}
            </p>
          )}
        </div>
        <div className="text-right shrink-0 ml-3">
          <p style={{ color: 'var(--macro-protein)' }} className="text-sm font-semibold tabular-nums">
            {food.protein_per_100g}g P
          </p>
          <p style={{ color: 'var(--text-muted)' }} className="text-xs tabular-nums">
            {food.calories_per_100g} kcal /100g
          </p>
        </div>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          onTogglePin(food)
        }}
        style={{ color: isPinned ? '#F59E0B' : 'var(--text-muted)' }}
        className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 active:opacity-70"
        aria-label={isPinned ? `Unpin ${food.name}` : `Pin ${food.name}`}
        title={isPinned ? 'Unpin favorite' : 'Pin favorite'}
      >
        {isPinned ? '★' : '☆'}
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------
export default function MealLogPage() {
  const router = useRouter()
  const { user } = useAuth()

  const [targetDate, setTargetDate] = useState<string>(() => todayDateString())
  const [initialSlot, setInitialSlot] = useState<MealLog['meal_slot']>(() => defaultMealSlot())
  const { activePhase, resolvedTargets, isTrainingDay } = usePhase(targetDate)

  const [mode, setMode] = useState<Mode>('search')
  const [selectedFood, setSelectedFood] = useState<UnifiedFoodItem | null>(null)
  const [isLogging, setIsLogging] = useState(false)
  const [logError, setLogError] = useState<string | null>(null)

  // Persistent remaining header pill state
  const [dayLogs, setDayLogs] = useState<MealLog[]>([])

  // Pinned favorites state
  const [pinnedFoods, setPinnedFoods] = useState<PinnedFood[]>([])

  // ── SEARCH STATE ──
  const [query, setQuery] = useState('')
  const [localResults, setLocalResults] = useState<FoodItem[]>([])
  const [offResults, setOffResults] = useState<ExternalFoodItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // ── SCANNER & OCR STATE ──
  const [showScanner, setShowScanner] = useState(false)
  const [showLabelScanner, setShowLabelScanner] = useState(false)
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false)
  const [scannerNotification, setScannerNotification] = useState<string | null>(null)
  const [notFoundBarcode, setNotFoundBarcode] = useState<string | null>(null)

  // ── RECENT / CACHED STATE ──
  const [recentFoods, setRecentFoods] = useState<FoodItem[]>([])
  const [cachedFoods, setCachedFoods] = useState<ExternalFoodItem[]>([])
  const [recentLoaded, setRecentLoaded] = useState(false)

  // ── QUICK ADD STATE ──
  const [qaName, setQaName]         = useState('')
  const [qaCalories, setQaCalories] = useState('')
  const [qaProtein, setQaProtein]   = useState('')
  const [qaCarbs, setQaCarbs]       = useState('')
  const [qaFat, setQaFat]           = useState('')
  const [qaGrams, setQaGrams]       = useState('')
  const [qaSlot, setQaSlot]         = useState<MealLog['meal_slot']>(() => defaultMealSlot())
  const [qaBarcode, setQaBarcode]   = useState<string | undefined>()
  const [qaSubmitting, setQaSubmitting] = useState(false)
  const [qaError, setQaError]       = useState<string | null>(null)

  // ── SMART TEXT STATE ──
  const [smartText, setSmartText] = useState('')
  const [smartItems, setSmartItems] = useState<ParsedMealEntry[]>([])
  const [smartSlot, setSmartSlot] = useState<MealLog['meal_slot']>(() => defaultMealSlot())
  const [smartSource, setSmartSource] = useState<'llm' | 'local' | null>(null)
  const [smartWarning, setSmartWarning] = useState<string | null>(null)
  const [isParsingSmart, setIsParsingSmart] = useState(false)
  const [isLoggingSmart, setIsLoggingSmart] = useState(false)

  // Parse ?slot= and ?date= from URL without useSearchParams (static export safe)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const d = params.get('date')
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      setTargetDate(d)
    }
    const s = params.get('slot')
    if (isMealSlot(s)) {
      setInitialSlot(s)
      setQaSlot(s)
      setSmartSlot(s)
    }
  }, [])

  // Auto-focus search input on mount
  useEffect(() => {
    if (mode === 'search') {
      searchInputRef.current?.focus()
    }
  }, [mode])

  // Load locally cached OFF foods and pinned favorites on mount
  useEffect(() => {
    setCachedFoods(getRecentCachedOffFoods(15))
    setPinnedFoods(getPinnedFoods())
  }, [])

  // Load targetDate meals for the persistent "Remaining" header pill
  useEffect(() => {
    if (!user) return
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    if (isGuest) {
      const logs = localStore
        .getMealLogs()
        .filter((l) => l.date.slice(0, 10) === targetDate.slice(0, 10))
      setDayLogs(logs)
      return
    }
    const start = `${targetDate} 00:00:00`
    const end = `${targetDate} 23:59:59`
    fetchMealsWithCache(targetDate, user.id, async () => {
      const res = await pb.collection('meal_logs').getList(1, 200, {
        filter: pb.filter('user = {:userId} && date >= {:start} && date <= {:end}', {
          userId: user.id,
          start,
          end,
        }),
      })
      return res.items as MealLog[]
    })
      .then(({ meals }) => setDayLogs(meals))
      .catch(() => {})
  }, [user, targetDate])

  // Switch to recent mode on open if recent foods exist
  useEffect(() => {
    if (!user || recentLoaded) return
    let cancelled = false
    const loadRecent = async () => {
      try {
        const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
        if (isGuest) {
          const guestMealLogs = localStore.getMealLogs()
          const seen = new Set<string>()
          const foods: FoodItem[] = []
          for (let i = guestMealLogs.length - 1; i >= 0; i--) {
            const log = guestMealLogs[i]
            const fid = log.food_item || log.id
            if (fid && !seen.has(fid) && log.expand?.food_item) {
              seen.add(fid)
              foods.push(log.expand.food_item)
              if (foods.length >= 10) break
            }
          }
          if (!cancelled) {
            setRecentFoods(foods)
            setRecentLoaded(true)
            if (foods.length > 0 && mode === 'search' && query === '') {
              setMode('recent')
            }
          }
          return
        }

        const userId = pb.authStore.model?.id ?? user.id
        const result = await pb.collection('meal_logs').getList(1, 60, {
          filter: pb.filter('user = {:userId} && food_item != ""', { userId }),
          sort: 'meal_slot,-id',
          expand: 'food_item',
        })
        const seen = new Set<string>()
        const foods: FoodItem[] = []
        for (const log of result.items as MealLog[]) {
          const fid = log.food_item
          if (fid && !seen.has(fid) && log.expand?.food_item) {
            seen.add(fid)
            foods.push(log.expand.food_item)
            if (foods.length >= 10) break
          }
        }
        if (!cancelled) {
          setRecentFoods(foods)
          setRecentLoaded(true)
          if (foods.length > 0 && mode === 'search' && query === '') {
            setMode('recent')
          }
        }
      } catch {
        if (!cancelled) setRecentLoaded(true)
      }
    }
    loadRecent()
    return () => { cancelled = true }
  }, [user, recentLoaded, mode, query])

  const pinnedKeys = new Set(pinnedFoods.map((p) => p.key))

  const handleTogglePin = (food: UnifiedFoodItem) => {
    const res = togglePinnedFood({
      id: food.id,
      name: food.name,
      brand: food.brand,
      calories_per_100g: food.calories_per_100g,
      protein_per_100g: food.protein_per_100g,
      carbs_per_100g: food.carbs_per_100g,
      fat_per_100g: food.fat_per_100g,
      fibre_per_100g: food.fibre_per_100g,
      default_serving_g: food.default_serving_g,
      serving_label: food.serving_label,
      source: food.source,
      barcode: food.barcode,
    })
    setPinnedFoods(res.list)
  }

  // Explicit submit-driven hybrid search (Local PocketBase + Open Food Facts)
  const executeSearch = useCallback(
    async (rawQuery: string) => {
      const cleanQuery = rawQuery.trim()
      if (!cleanQuery) {
        setLocalResults([])
        setOffResults([])
        setHasSearched(false)
        return
      }
      if (!user) return

      setIsSearching(true)
      setHasSearched(true)
      setSelectedFood(null)

      try {
        const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

        const localPromise = isGuest
          ? Promise.resolve(
              localStore
                .getFoodItems()
                .filter(
                  (f) =>
                    f.name.toLowerCase().includes(cleanQuery.toLowerCase()) ||
                    (f.brand && f.brand.toLowerCase().includes(cleanQuery.toLowerCase()))
                )
            )
          : pb
              .collection('food_items')
              .getList(1, 20, {
                filter: buildFoodSearchFilter(cleanQuery),
                sort: '+name',
              })
              .then((res) => res.items as FoodItem[])
              .catch(() => [] as FoodItem[])

        const countryCode = getPersistedCountry() || user.country || 'UK'
        const offPromise =
          cleanQuery.length >= 2
            ? searchOpenFoodFacts(cleanQuery, 20, countryCode).catch(() => [] as ExternalFoodItem[])
            : Promise.resolve([] as ExternalFoodItem[])

        const [localRes, offRes] = await Promise.all([localPromise, offPromise])

        setLocalResults(localRes)
        const localNames = new Set(localRes.map((f) => f.name.toLowerCase().trim()))
        setOffResults(offRes.filter((item) => !localNames.has(item.name.toLowerCase().trim())))
      } catch {
        setLocalResults([])
        setOffResults([])
      } finally {
        setIsSearching(false)
      }
    },
    [user]
  )

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (mode !== 'search') setMode('search')
    executeSearch(query)
  }

  const handleModeChange = (m: Mode) => {
    setMode(m)
    setSelectedFood(null)
    setLogError(null)
    setScannerNotification(null)
    setNotFoundBarcode(null)
  }

  const handleSelectFood = (food: UnifiedFoodItem) => {
    const isSame = selectedFood?.id
      ? selectedFood.id === food.id
      : selectedFood?.name === food.name && selectedFood?.barcode === food.barcode

    setSelectedFood(isSame ? null : food)
    setLogError(null)
  }

  // ── Log a food item (reusable by Search, Recent, Pinned, Recipes) ──
  const handleLogFood = useCallback(
    async (food: UnifiedFoodItem, grams: number, slot: MealLog['meal_slot']) => {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
      const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
      if (!isGuest && (!currentUserId || currentUserId === GUEST_USER_ID || !pb.authStore.isValid)) {
        setLogError('Session expired. Please log in again.')
        return
      }
      setIsLogging(true)
      setLogError(null)

      try {
        if (food.barcode) {
          cacheBarcodeProduct(food.barcode, {
            name: food.name.trim(),
            brand: food.brand?.trim() || undefined,
            calories_per_100g: food.calories_per_100g,
            protein_per_100g: food.protein_per_100g,
            carbs_per_100g: food.carbs_per_100g ?? 0,
            fat_per_100g: food.fat_per_100g ?? 0,
            fibre_per_100g: food.fibre_per_100g,
            default_serving_g: food.default_serving_g ?? 100,
            serving_label: food.serving_label,
            barcode: food.barcode,
            source: 'open_food_facts',
          })
          setCachedFoods(getRecentCachedOffFoods(15))
        }

        let foodItemId = food.id
        const macros = scaleMacros(foodToScaleInput(food), grams)

        if (isGuest) {
          if (!foodItemId) {
            const guestFood: FoodItem = {
              id: `guest-food-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              collectionId: 'food_items',
              collectionName: 'food_items',
              created: new Date().toISOString(),
              updated: new Date().toISOString(),
              created_by: GUEST_USER_ID,
              name: food.name.trim(),
              brand: food.brand?.trim() || undefined,
              calories_per_100g: food.calories_per_100g,
              protein_per_100g: food.protein_per_100g,
              carbs_per_100g: food.carbs_per_100g ?? 0,
              fat_per_100g: food.fat_per_100g ?? 0,
              fibre_per_100g: food.fibre_per_100g,
              default_serving_g: food.default_serving_g ?? 100,
              serving_label: food.serving_label,
              source: food.source ?? 'open_food_facts',
              barcode: food.barcode,
            }
            localStore.saveFoodItem(guestFood)
            foodItemId = guestFood.id
          }

          localStore.saveMealLog({
            id: `guest-meal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            collectionId: 'meal_logs',
            collectionName: 'meal_logs',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            user: GUEST_USER_ID,
            phase: activePhase?.id,
            food_item: foodItemId,
            date: `${targetDate} 00:00:00`,
            meal_slot: slot,
            amount_g: grams,
            calories: macros.calories,
            protein_g: macros.protein_g,
            carbs_g: macros.carbs_g,
            fat_g: macros.fat_g,
            is_training_day: isTrainingDay,
            expand: {
              food_item: {
                id: foodItemId,
                name: food.name.trim(),
                brand: food.brand?.trim() || undefined,
                calories_per_100g: food.calories_per_100g,
                protein_per_100g: food.protein_per_100g,
                carbs_per_100g: food.carbs_per_100g ?? 0,
                fat_per_100g: food.fat_per_100g ?? 0,
              } as FoodItem,
            },
          })
          router.push('/dashboard')
          return
        }

        if (!foodItemId) {
          if (food.barcode) {
            try {
              const existing = await pb.collection('food_items').getList(1, 1, {
                filter: pb.filter('barcode = {:barcode}', { barcode: food.barcode }),
              })
              if (existing.items.length > 0) foodItemId = existing.items[0].id
            } catch {
              // Proceed to create
            }
          }
          if (!foodItemId) {
            const created = await createRecordAllowingZeroMacros<{ id: string }>('food_items', {
              created_by: currentUserId,
              name: food.name.trim(),
              brand: food.brand?.trim() || undefined,
              calories_per_100g: food.calories_per_100g,
              protein_per_100g: food.protein_per_100g,
              carbs_per_100g: food.carbs_per_100g ?? 0,
              fat_per_100g: food.fat_per_100g ?? 0,
              fibre_per_100g: food.fibre_per_100g,
              default_serving_g: food.default_serving_g ?? 100,
              serving_label: food.serving_label,
              source: food.source ?? 'open_food_facts',
              barcode: food.barcode,
            })
            foodItemId = created.id
          }
        }

        const payload = formatMealLogPayload({
          user: currentUserId!,
          phase: activePhase?.id,
          food_item: foodItemId,
          date: `${targetDate} 00:00:00`,
          meal_slot: slot,
          amount_g: grams,
          calories: macros.calories,
          protein_g: macros.protein_g,
          carbs_g: macros.carbs_g,
          fat_g: macros.fat_g,
          is_training_day: isTrainingDay,
        })

        const createdMeal = await createRecordAllowingZeroMacros<MealLog>('meal_logs', payload)
        localStore.upsertCachedMeal(
          {
            ...createdMeal,
            expand: {
              food_item: {
                id: foodItemId,
                name: food.name.trim(),
                brand: food.brand?.trim() || undefined,
                calories_per_100g: food.calories_per_100g,
                protein_per_100g: food.protein_per_100g,
                carbs_per_100g: food.carbs_per_100g ?? 0,
                fat_per_100g: food.fat_per_100g ?? 0,
              } as FoodItem,
            },
          },
          currentUserId
        )

        router.push('/dashboard')
      } catch (err) {
        setLogError(formatPocketBaseError(err, 'Failed to log meal'))
      } finally {
        setIsLogging(false)
      }
    },
    [user, activePhase, isTrainingDay, targetDate, router]
  )

  // ── Barcode Detection Handler ──
  const handleBarcodeScanned = async (barcode: string) => {
    setIsLookingUpBarcode(true)
    setScannerNotification(null)
    setNotFoundBarcode(null)

    try {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

      if (isGuest) {
        const guestMatch = localStore.getFoodItems().find((f) => f.barcode === barcode)
        if (guestMatch) {
          setSelectedFood(guestMatch)
          setShowScanner(false)
          setMode('search')
          setScannerNotification(`Found locally: ${guestMatch.name}`)
          return
        }
      } else {
        try {
          const localMatch = await pb.collection('food_items').getList(1, 1, {
            filter: pb.filter('barcode = {:barcode}', { barcode }),
          })
          if (localMatch.items.length > 0) {
            const item = localMatch.items[0] as FoodItem
            setSelectedFood(item)
            setShowScanner(false)
            setMode('search')
            setScannerNotification(`Found locally: ${item.name}`)
            return
          }
        } catch {
          // Fallback to cache / OFF
        }
      }

      const cachedProduct = getCachedBarcodeProduct(barcode)
      if (cachedProduct) {
        setSelectedFood(cachedProduct)
        setShowScanner(false)
        setMode('search')
        setScannerNotification(`Found in device cache: ${cachedProduct.name}`)
        return
      }

      const offProduct = await fetchProductByBarcode(barcode)
      if (offProduct) {
        setCachedFoods(getRecentCachedOffFoods(15))
        setSelectedFood(offProduct)
        setShowScanner(false)
        setMode('search')
        setScannerNotification(`Found in Open Food Facts: ${offProduct.name}`)
        return
      }

      // Not found anywhere -> prompt Quick Add + Scan Nutrition Label fallback
      setShowScanner(false)
      setMode('quick_add')
      setQaBarcode(barcode)
      setNotFoundBarcode(barcode)
      setScannerNotification(`Barcode ${barcode} not found. Quick-add it below or scan its nutrition label.`)
    } catch (err) {
      setShowScanner(false)
      setScannerNotification(`Error searching for barcode: ${err instanceof Error ? err.message : 'Lookup failed'}`)
    } finally {
      setIsLookingUpBarcode(false)
    }
  }

  // ── Apply OCR Nutrition Label result into Quick Add ──
  const handleApplyNutritionLabel = (payload: NutritionLabelApplyPayload) => {
    setQaCalories(payload.calories)
    setQaProtein(payload.protein_g)
    setQaCarbs(payload.carbs_g)
    setQaFat(payload.fat_g)
    setQaGrams(payload.serving_g)
    setShowLabelScanner(false)
    setMode('quick_add')
    setScannerNotification(
      payload.basis === 'per_serving'
        ? `Nutrition label loaded (per ${payload.serving_g}g serving) — review and tap Log It.`
        : 'Nutrition label loaded (per 100g) — review and tap Log It.'
    )
  }

  // ── Quick Add submit ──
  const handleQuickAdd = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
    if (!isGuest && (!currentUserId || currentUserId === GUEST_USER_ID || !pb.authStore.isValid)) {
      setQaError('Session expired. Please log in again.')
      return
    }
    if (!qaName.trim()) { setQaError('Name is required'); return }
    if (qaCalories.trim() === '') { setQaError('Calories are required'); return }

    const grams = qaGrams.trim() ? parseFloat(qaGrams) : 100
    const calories = parseFloat(qaCalories)
    const protein  = qaProtein.trim() ? parseFloat(qaProtein) : 0
    const carbs    = qaCarbs.trim() ? parseFloat(qaCarbs) : 0
    const fat      = qaFat.trim()   ? parseFloat(qaFat)   : 0

    if (
      isNaN(calories) || calories < 0 ||
      isNaN(protein) || protein < 0 ||
      isNaN(carbs) || carbs < 0 ||
      isNaN(fat) || fat < 0 ||
      isNaN(grams) || grams <= 0
    ) {
      setQaError('Please enter valid numbers')
      return
    }

    setQaSubmitting(true)
    setQaError(null)

    try {
      const factor = 100 / grams

      if (isGuest) {
        const guestFood: FoodItem = {
          id: `guest-qa-${Date.now()}`,
          collectionId: 'food_items',
          collectionName: 'food_items',
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          created_by: GUEST_USER_ID,
          name: qaName.trim(),
          calories_per_100g: Math.round(calories * factor * 10) / 10,
          protein_per_100g:  Math.round(protein  * factor * 10) / 10,
          carbs_per_100g:    Math.round(carbs    * factor * 10) / 10,
          fat_per_100g:      Math.round(fat      * factor * 10) / 10,
          default_serving_g: grams,
          source: 'quick_add',
          barcode: qaBarcode,
        }
        localStore.saveFoodItem(guestFood)

        localStore.saveMealLog({
          id: `guest-meal-qa-${Date.now()}`,
          collectionId: 'meal_logs',
          collectionName: 'meal_logs',
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          user: GUEST_USER_ID,
          phase: activePhase?.id,
          food_item: guestFood.id,
          quick_add_name: qaName.trim(),
          date: `${targetDate} 00:00:00`,
          meal_slot: qaSlot,
          amount_g: grams,
          calories,
          protein_g: protein,
          carbs_g: carbs,
          fat_g: fat,
          is_training_day: isTrainingDay,
          expand: { food_item: guestFood },
        })
        router.push('/dashboard')
        return
      }

      const foodItem = await createRecordAllowingZeroMacros<FoodItem>('food_items', {
        created_by: currentUserId,
        name: qaName.trim(),
        calories_per_100g: Math.round(calories * factor * 10) / 10,
        protein_per_100g:  Math.round(protein  * factor * 10) / 10,
        carbs_per_100g:    Math.round(carbs    * factor * 10) / 10,
        fat_per_100g:      Math.round(fat      * factor * 10) / 10,
        default_serving_g: grams,
        source: 'quick_add',
        barcode: qaBarcode,
      })

      const payload = formatMealLogPayload({
        user: currentUserId!,
        phase: activePhase?.id,
        food_item: foodItem.id,
        quick_add_name: qaName.trim(),
        date: `${targetDate} 00:00:00`,
        meal_slot: qaSlot,
        amount_g: grams,
        calories,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        is_training_day: isTrainingDay,
      })

      const createdMeal = await createRecordAllowingZeroMacros<MealLog>('meal_logs', payload)
      localStore.upsertCachedMeal(
        {
          ...createdMeal,
          expand: { food_item: foodItem },
        },
        currentUserId
      )

      router.push('/dashboard')
    } catch (err) {
      setQaError(formatPocketBaseError(err, 'Failed to log meal'))
    } finally {
      setQaSubmitting(false)
    }
  }

  // ── Smart Text handlers ──
  const handleParseSmartText = async () => {
    if (!smartText.trim()) return
    setIsParsingSmart(true)
    setSmartWarning(null)
    try {
      const result = await parseSmartMealText(smartText, {
        context: {
          pinnedFoods,
          cachedFoods,
          savedFoods: localStore.getFoodItems(),
          servingPresets: getAllServingPresets(),
        },
      })
      setSmartItems(result.items)
      setSmartSource(result.source)
      setSmartWarning(result.warning ?? null)
    } finally {
      setIsParsingSmart(false)
    }
  }

  const updateSmartItemGrams = (id: string, gramsStr: string) => {
    const g = parseFloat(gramsStr)
    setSmartItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item
        if (isNaN(g) || g <= 0) return { ...item, grams: 0 }
        const hasDensity = item.calories_per_100g > 0 || item.protein_per_100g > 0
        if (!hasDensity) return { ...item, grams: g }
        const scaled = scaleMacros(
          {
            calories: item.calories_per_100g,
            protein_g: item.protein_per_100g,
            carbs_g: item.carbs_per_100g,
            fat_g: item.fat_per_100g,
          },
          g
        )
        return {
          ...item,
          grams: g,
          calories: scaled.calories,
          protein_g: scaled.protein_g,
          carbs_g: scaled.carbs_g,
          fat_g: scaled.fat_g,
        }
      })
    )
  }

  const handleLogAllSmart = async () => {
    const validItems = smartItems.filter((item) => item.name.trim() && item.grams > 0)
    if (validItems.length === 0) return
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
    if (!isGuest && (!currentUserId || currentUserId === GUEST_USER_ID || !pb.authStore.isValid)) {
      setLogError('Session expired. Please log in again.')
      return
    }
    setIsLoggingSmart(true)
    setLogError(null)

    try {
      for (const item of validItems) {
        if (isGuest) {
          const guestFood: FoodItem = {
            id: item.food_item_id || `guest-smart-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            collectionId: 'food_items',
            collectionName: 'food_items',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            created_by: GUEST_USER_ID,
            name: item.name.trim(),
            calories_per_100g: item.grams > 0 ? Math.round((item.calories / item.grams) * 1000) / 10 : item.calories_per_100g,
            protein_per_100g: item.grams > 0 ? Math.round((item.protein_g / item.grams) * 1000) / 10 : item.protein_per_100g,
            carbs_per_100g: item.grams > 0 ? Math.round((item.carbs_g / item.grams) * 1000) / 10 : item.carbs_per_100g,
            fat_per_100g: item.grams > 0 ? Math.round((item.fat_g / item.grams) * 1000) / 10 : item.fat_per_100g,
            source: 'quick_add',
            barcode: item.barcode,
          }
          localStore.saveMealLog({
            id: `guest-meal-smart-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            collectionId: 'meal_logs',
            collectionName: 'meal_logs',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            user: GUEST_USER_ID,
            phase: activePhase?.id,
            quick_add_name: item.name.trim(),
            date: `${targetDate} 00:00:00`,
            meal_slot: smartSlot,
            amount_g: item.grams,
            calories: Math.round(item.calories),
            protein_g: Math.round(item.protein_g * 10) / 10,
            carbs_g: Math.round(item.carbs_g * 10) / 10,
            fat_g: Math.round(item.fat_g * 10) / 10,
            is_training_day: isTrainingDay,
            expand: { food_item: guestFood },
          })
          continue
        }

        const payload = formatMealLogPayload({
          user: currentUserId!,
          phase: activePhase?.id,
          food_item:
            item.food_item_id && !item.food_item_id.startsWith('guest-')
              ? item.food_item_id
              : undefined,
          quick_add_name: item.name.trim(),
          date: `${targetDate} 00:00:00`,
          meal_slot: smartSlot,
          amount_g: item.grams,
          calories: Math.round(item.calories),
          protein_g: Math.round(item.protein_g * 10) / 10,
          carbs_g: Math.round(item.carbs_g * 10) / 10,
          fat_g: Math.round(item.fat_g * 10) / 10,
          is_training_day: isTrainingDay,
        })

        const created = await createRecordAllowingZeroMacros<MealLog>('meal_logs', payload)
        localStore.upsertCachedMeal(created, currentUserId)
      }
      router.push('/dashboard')
    } catch (err) {
      setLogError(formatPocketBaseError(err, 'Failed to log items'))
    } finally {
      setIsLoggingSmart(false)
    }
  }

  // Remaining header pill computation (uses single source of truth: active Phase -> standalone)
  const remainingPill = (() => {
    if (!resolvedTargets) return null
    const progress = calcMacroProgress(
      selectDayTargets(resolvedTargets.targets, isTrainingDay ? 'training' : 'rest'),
      dayLogs
    )
    const pLeft = Math.round(progress.remaining.protein_g)
    const cLeft = Math.round(progress.remaining.calories)
    if (pLeft === 0 && cLeft === 0) return 'Target reached'
    return `${pLeft}g P · ${cLeft} kcal left`
  })()

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-32"
    >
      {/* Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          onScan={handleBarcodeScanned}
          onClose={() => setShowScanner(false)}
          isLookingUp={isLookingUpBarcode}
        />
      )}

      {/* Nutrition Label OCR Modal */}
      {showLabelScanner && (
        <NutritionLabelScanner
          onApply={handleApplyNutritionLabel}
          onClose={() => setShowLabelScanner(false)}
        />
      )}

      {/* Sticky Top Bar: Back + Remaining Pill */}
      <div className="mb-4 flex items-center justify-between gap-2 sticky top-0 z-20 py-1.5" style={{ backgroundColor: 'var(--bg-primary)' }}>
        <Link href="/dashboard" style={{ color: 'var(--text-muted)' }} className="text-sm shrink-0">
          ← Back
        </Link>

        {remainingPill && (
          <div
            className="vm-card px-3 py-1 text-[11px] font-semibold tabular-nums truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            <span style={{ color: 'var(--macro-protein)' }}>{remainingPill}</span>
          </div>
        )}
      </div>

      {/* Heading + Scan Barcode button */}
      <div className="flex items-center justify-between mb-4 gap-2">
        <div>
          <h1 style={{ color: 'var(--text-primary)' }} className="vm-heading text-xl">
            Log Meal
          </h1>
          <p style={{ color: 'var(--text-muted)' }} className="text-[11px] mt-0.5">
            {MEAL_SLOT_LABELS[initialSlot]} · {targetDate}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowScanner(true)}
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold active:opacity-80 transition-opacity shrink-0"
        >
          <span className="text-sm">📷</span>
          <span>Scan Barcode</span>
        </button>
      </div>

      {/* Mode selector (5 compact tabs fit cleanly on 360px) */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="flex rounded-xl p-1 mb-4 gap-0.5"
      >
        {(
          [
            { id: 'search', label: 'Search' },
            { id: 'recent', label: 'Recent' },
            { id: 'recipes', label: 'Recipes' },
            { id: 'smart', label: 'Smart' },
            { id: 'quick_add', label: 'Quick' },
          ] as { id: Mode; label: string }[]
        ).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => handleModeChange(id)}
            style={
              mode === id
                ? { backgroundColor: 'var(--accent)', color: '#fff' }
                : { color: 'var(--text-muted)' }
            }
            className="flex-1 rounded-lg py-2 text-xs font-semibold transition-colors"
          >
            {label}
          </button>
        ))}
      </div>

      {/* Global Search Input (submit-driven to protect Open Food Facts API) */}
      {(mode === 'search' || mode === 'recent') && (
        <form onSubmit={handleSearchSubmit} className="flex gap-2 mb-3">
          <div className="relative flex-1 min-w-0">
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                const val = e.target.value
                setQuery(val)
                setSelectedFood(null)
                setHasSearched(false)
                if (mode !== 'search') setMode('search')
              }}
              placeholder="Search foods (e.g. oats, chicken, yogurt)…"
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-full rounded-xl pl-4 pr-11 py-3 text-sm outline-none"
            />
            <button
              type="button"
              onClick={() => setShowScanner(true)}
              title="Scan Barcode"
              style={{ color: 'var(--text-muted)' }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2"
            >
              📷
            </button>
          </div>
          <button
            type="submit"
            disabled={isSearching || query.trim().length < 2}
            style={{
              backgroundColor: 'var(--accent)',
              opacity: isSearching || query.trim().length < 2 ? 0.5 : 1,
            }}
            className="vm-btn px-4 py-3 text-sm font-semibold text-white shrink-0 transition-opacity"
          >
            {isSearching ? '…' : 'Search'}
          </button>
        </form>
      )}

      {/* Notification banner (e.g. from scanner / OCR) */}
      {scannerNotification && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="text-xs rounded-xl px-4 py-3 mb-4 flex flex-col gap-2"
        >
          <div className="flex items-start justify-between gap-2">
            <span>{scannerNotification}</span>
            <button
              type="button"
              onClick={() => {
                setScannerNotification(null)
                setNotFoundBarcode(null)
              }}
              style={{ color: 'var(--text-muted)' }}
              className="text-sm leading-none shrink-0"
            >
              ✕
            </button>
          </div>
          {notFoundBarcode && (
            <button
              type="button"
              onClick={() => setShowLabelScanner(true)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--accent)',
                color: 'var(--accent)',
              }}
              className="self-start rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              📋 Scan Nutrition Label
            </button>
          )}
        </div>
      )}

      {/* Shared log error */}
      {logError && (
        <p
          style={{ color: '#ef4444', backgroundColor: 'var(--bg-card)', border: '1px solid #ef4444' }}
          className="text-sm rounded-xl px-4 py-3 mb-4"
        >
          {logError}
        </p>
      )}

      {/* ── SEARCH MODE ── */}
      {mode === 'search' && (
        <div>
          {isSearching && (
            <p style={{ color: 'var(--text-muted)' }} className="text-sm animate-pulse mb-3">
              Searching local foods &amp; Open Food Facts…
            </p>
          )}

          {selectedFood && (
            <div className="mb-4">
              <ServingPanel
                food={selectedFood}
                defaultSlot={initialSlot}
                onLog={handleLogFood}
                isLogging={isLogging}
              />
            </div>
          )}

          {/* Pinned Favorites shown at top when search hasn't been submitted */}
          {!hasSearched && pinnedFoods.length > 0 && (
            <div className="mb-4">
              <p
                style={{ color: 'var(--text-muted)' }}
                className="text-xs font-semibold uppercase tracking-wider mb-2"
              >
                ★ Pinned Favorites
              </p>
              <div className="flex flex-col gap-2">
                {pinnedFoods.map((food) => (
                  <FoodListItem
                    key={food.key}
                    food={food}
                    isSelected={selectedFood?.name === food.name && selectedFood?.barcode === food.barcode}
                    isPinned={true}
                    onSelect={handleSelectFood}
                    onTogglePin={handleTogglePin}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Results: Local foods */}
          {localResults.length > 0 && (
            <div className="mb-4">
              <p style={{ color: 'var(--text-muted)' }} className="text-xs font-semibold uppercase tracking-wider mb-2">
                Your Saved Foods
              </p>
              <div className="flex flex-col gap-2">
                {localResults.map((food) => (
                  <FoodListItem
                    key={food.id}
                    food={food}
                    isSelected={selectedFood?.id === food.id}
                    isPinned={pinnedKeys.has(getFoodKey(food))}
                    onSelect={handleSelectFood}
                    onTogglePin={handleTogglePin}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Results: Open Food Facts */}
          {offResults.length > 0 && (
            <div className="mb-4">
              <p style={{ color: 'var(--text-muted)' }} className="text-xs font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <span>Open Food Facts Results</span>
                <span className="text-[10px] text-amber-500 font-normal">(tap to auto-save)</span>
              </p>
              <div className="flex flex-col gap-2">
                {offResults.map((food, idx) => (
                  <FoodListItem
                    key={food.barcode || `${food.name}-${idx}`}
                    food={food}
                    isSelected={selectedFood?.name === food.name && selectedFood?.barcode === food.barcode}
                    isPinned={pinnedKeys.has(getFoodKey(food))}
                    onSelect={handleSelectFood}
                    onTogglePin={handleTogglePin}
                  />
                ))}
              </div>
            </div>
          )}

          {!isSearching && query.trim().length >= 2 && !hasSearched && (
            <p style={{ color: 'var(--text-muted)' }} className="text-xs text-center py-4">
              Tap Search to look up saved foods &amp; Open Food Facts
            </p>
          )}

          {!isSearching && hasSearched && query.trim().length >= 2 && localResults.length === 0 && offResults.length === 0 && (
            <div className="text-center py-8">
              <p style={{ color: 'var(--text-muted)' }} className="text-sm mb-3">
                No results for &ldquo;{query}&rdquo;
              </p>
              <button
                type="button"
                onClick={() => {
                  setMode('quick_add')
                  setQaName(query.trim())
                }}
                style={{ backgroundColor: 'var(--accent)' }}
                className="vm-btn px-4 py-2 text-xs font-semibold text-white"
              >
                Quick Add &ldquo;{query}&rdquo;
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── RECENT MODE ── */}
      {mode === 'recent' && (() => {
        const recentKeys = new Set(
          recentFoods.flatMap((f) => [
            f.barcode ? `bc:${f.barcode}` : '',
            `nm:${f.name.toLowerCase().trim()}`,
          ]).filter(Boolean)
        )
        const uniqueCachedFoods = cachedFoods.filter(
          (f) =>
            !(f.barcode && recentKeys.has(`bc:${f.barcode}`)) &&
            !recentKeys.has(`nm:${f.name.toLowerCase().trim()}`) &&
            !pinnedKeys.has(getFoodKey(f))
        )

        if (pinnedFoods.length === 0 && recentFoods.length === 0 && uniqueCachedFoods.length === 0) {
          return (
            <div
              style={{ color: 'var(--text-muted)' }}
              className="vm-card p-6 text-sm text-center"
            >
              No recent foods yet — search, scan, or use Smart Text to add your first meal
            </div>
          )
        }

        return (
          <div className="flex flex-col gap-4">
            {pinnedFoods.length > 0 && (
              <div>
                <p
                  style={{ color: 'var(--text-muted)' }}
                  className="text-xs font-semibold uppercase tracking-wider mb-2"
                >
                  ★ Pinned Favorites
                </p>
                <div className="flex flex-col gap-2">
                  {pinnedFoods.map((food) => {
                    const isSelected =
                      selectedFood?.name === food.name && selectedFood?.barcode === food.barcode
                    return (
                      <div key={food.key}>
                        <FoodListItem
                          food={food}
                          isSelected={isSelected}
                          isPinned={true}
                          onSelect={handleSelectFood}
                          onTogglePin={handleTogglePin}
                        />
                        {isSelected && (
                          <ServingPanel
                            food={food}
                            defaultSlot={initialSlot}
                            onLog={handleLogFood}
                            isLogging={isLogging}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {recentFoods.length > 0 && (
              <div>
                <p
                  style={{ color: 'var(--text-muted)' }}
                  className="text-xs font-semibold uppercase tracking-wider mb-2"
                >
                  Recent Foods
                </p>
                <div className="flex flex-col gap-2">
                  {recentFoods.map((food) => (
                    <div key={food.id}>
                      <FoodListItem
                        food={food}
                        isSelected={selectedFood?.id === food.id}
                        isPinned={pinnedKeys.has(getFoodKey(food))}
                        onSelect={handleSelectFood}
                        onTogglePin={handleTogglePin}
                      />
                      {selectedFood?.id === food.id && (
                        <ServingPanel
                          food={food}
                          defaultSlot={initialSlot}
                          onLog={handleLogFood}
                          isLogging={isLogging}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {uniqueCachedFoods.length > 0 && (
              <div>
                <p
                  style={{ color: 'var(--text-muted)' }}
                  className="text-xs font-semibold uppercase tracking-wider mb-2"
                >
                  Cached Foods (Offline Ready)
                </p>
                <div className="flex flex-col gap-2">
                  {uniqueCachedFoods.map((food, idx) => {
                    const isSelected =
                      selectedFood?.barcode === food.barcode && selectedFood?.name === food.name
                    return (
                      <div key={food.barcode || `${food.name}-${idx}`}>
                        <FoodListItem
                          food={food}
                          isSelected={isSelected}
                          isPinned={pinnedKeys.has(getFoodKey(food))}
                          onSelect={handleSelectFood}
                          onTogglePin={handleTogglePin}
                        />
                        {isSelected && (
                          <ServingPanel
                            food={food}
                            defaultSlot={initialSlot}
                            onLog={handleLogFood}
                            isLogging={isLogging}
                          />
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )
      })()}

      {/* ── RECIPES MODE ── */}
      {mode === 'recipes' && (
        <RecipeManager
          defaultSlot={initialSlot}
          onLogRecipe={(food, grams, slot) => handleLogFood(food, grams, slot)}
          isLogging={isLogging}
        />
      )}

      {/* ── SMART TEXT MODE ── */}
      {mode === 'smart' && (
        <div className="flex flex-col gap-3">
          <div className="vm-card p-4">
            <label
              htmlFor="smart-text-input"
              style={{ color: 'var(--text-muted)' }}
              className="block text-xs uppercase tracking-wider font-semibold mb-2"
            >
              Describe or dictate your meal
            </label>
            <textarea
              id="smart-text-input"
              rows={3}
              value={smartText}
              onChange={(e) => setSmartText(e.target.value)}
              placeholder='e.g. "2 slices sourdough, 2 eggs, 15g butter" or "chicken breast 180g, jasmine rice 200g"'
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="w-full rounded-xl px-3.5 py-2.5 text-sm outline-none mb-3"
            />
            <button
              type="button"
              onClick={handleParseSmartText}
              disabled={isParsingSmart || !smartText.trim()}
              style={{
                backgroundColor: 'var(--accent)',
                opacity: isParsingSmart || !smartText.trim() ? 0.5 : 1,
              }}
              className="vm-btn w-full py-2.5 text-sm font-semibold text-white"
            >
              {isParsingSmart ? 'Parsing…' : 'Parse Meal'}
            </button>
          </div>

          {smartWarning && (
            <p
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
              className="text-xs rounded-xl px-3 py-2"
            >
              {smartWarning}
            </p>
          )}

          {smartItems.length > 0 && (
            <>
              <div className="flex items-center justify-between">
                <p style={{ color: 'var(--text-muted)' }} className="text-xs font-semibold uppercase tracking-wider">
                  Review Parsed Items ({smartItems.length})
                </p>
                {smartSource && (
                  <span style={{ color: 'var(--accent)' }} className="text-[11px] font-medium">
                    {smartSource === 'llm' ? 'AI parsed' : 'Offline matcher'}
                  </span>
                )}
              </div>

              {smartItems.map((item) => (
                <div key={item.id} className="vm-card p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) =>
                        setSmartItems((prev) =>
                          prev.map((x) => (x.id === item.id ? { ...x, name: e.target.value } : x))
                        )
                      }
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        color: 'var(--text-primary)',
                      }}
                      className="flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-sm font-medium outline-none"
                    />
                    <span
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        color: item.matchedFrom === 'unmatched' ? 'var(--text-muted)' : 'var(--accent)',
                      }}
                      className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full shrink-0"
                    >
                      {item.matchedFrom === 'builtin'
                        ? 'Staple'
                        : item.matchedFrom === 'unmatched'
                        ? 'Manual'
                        : item.matchedFrom}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSmartItems((prev) => prev.filter((x) => x.id !== item.id))}
                      style={{ color: 'var(--text-muted)' }}
                      className="text-xs px-1"
                      aria-label={`Remove ${item.name}`}
                    >
                      ✕
                    </button>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      {
                        label: 'g',
                        val: item.grams,
                        onChange: (v: string) => updateSmartItemGrams(item.id, v),
                      },
                      {
                        label: 'kcal',
                        val: item.calories,
                        onChange: (v: string) =>
                          setSmartItems((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, calories: parseFloat(v) || 0 } : x
                            )
                          ),
                      },
                      {
                        label: 'P g',
                        val: item.protein_g,
                        onChange: (v: string) =>
                          setSmartItems((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, protein_g: parseFloat(v) || 0 } : x
                            )
                          ),
                      },
                      {
                        label: 'C g',
                        val: item.carbs_g,
                        onChange: (v: string) =>
                          setSmartItems((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, carbs_g: parseFloat(v) || 0 } : x
                            )
                          ),
                      },
                      {
                        label: 'F g',
                        val: item.fat_g,
                        onChange: (v: string) =>
                          setSmartItems((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? { ...x, fat_g: parseFloat(v) || 0 } : x
                            )
                          ),
                      },
                    ].map(({ label, val, onChange }) => (
                      <div key={label}>
                        <label
                          style={{ color: 'var(--text-muted)' }}
                          className="block text-[10px] text-center mb-0.5"
                        >
                          {label}
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.1"
                          min="0"
                          value={val}
                          onChange={(e) => onChange(e.target.value)}
                          style={{
                            backgroundColor: 'var(--bg-secondary)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-primary)',
                          }}
                          className="w-full rounded-lg px-1.5 py-1.5 text-xs text-center outline-none tabular-nums"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* Slot selector + Log All */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {MEAL_SLOTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSmartSlot(s)}
                    style={
                      smartSlot === s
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
                disabled={isLoggingSmart}
                onClick={handleLogAllSmart}
                style={{ backgroundColor: 'var(--accent)', opacity: isLoggingSmart ? 0.5 : 1 }}
                className="vm-btn w-full py-3.5 text-sm font-semibold text-white"
              >
                {isLoggingSmart ? 'Logging…' : `Log All (${smartItems.length} items)`}
              </button>
            </>
          )}
        </div>
      )}

      {/* ── QUICK ADD MODE ── */}
      {mode === 'quick_add' && (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => setShowLabelScanner(true)}
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px dashed var(--accent)',
              color: 'var(--accent)',
            }}
            className="vm-btn w-full py-3 text-xs font-semibold flex items-center justify-center gap-2 active:opacity-80"
          >
            <span>📋</span>
            <span>Scan Nutrition Label (pre-fill macros)</span>
          </button>

          {qaBarcode && (
            <div
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
              className="p-3 rounded-xl text-xs"
            >
              Linking to barcode:{' '}
              <span style={{ color: 'var(--text-primary)' }} className="font-mono">
                {qaBarcode}
              </span>
            </div>
          )}

          {[
            { label: 'Name', value: qaName, setter: setQaName, type: 'text', required: true, placeholder: 'e.g. Oat porridge' },
            { label: 'Calories', value: qaCalories, setter: setQaCalories, type: 'number', required: true, placeholder: 'kcal' },
            { label: 'Protein g', value: qaProtein, setter: setQaProtein, type: 'number', required: false, placeholder: '0' },
            { label: 'Carbs g', value: qaCarbs, setter: setQaCarbs, type: 'number', required: false, placeholder: 'g (optional)' },
            { label: 'Fat g', value: qaFat, setter: setQaFat, type: 'number', required: false, placeholder: 'g (optional)' },
            { label: 'Grams / serving', value: qaGrams, setter: setQaGrams, type: 'number', required: false, placeholder: '100 (serving size for macros above)' },
          ].map(({ label, value, setter, type, required, placeholder }) => (
            <div key={label} className="flex flex-col gap-1.5">
              <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
                {label}{required && <span> *</span>}
              </label>
              <input
                type={type}
                inputMode={type === 'number' ? 'decimal' : undefined}
                step={type === 'number' ? '0.1' : undefined}
                value={value}
                onChange={(e) => setter(e.target.value)}
                placeholder={placeholder}
                style={{
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-primary)',
                }}
                className="rounded-lg px-4 py-3 text-sm outline-none"
              />
            </div>
          ))}

          {/* Meal slot selector */}
          <div className="flex flex-col gap-1.5">
            <label style={{ color: 'var(--text-muted)' }} className="text-xs uppercase tracking-widest font-medium">
              Meal
            </label>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {MEAL_SLOTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQaSlot(s)}
                  style={
                    qaSlot === s
                      ? { backgroundColor: 'var(--accent)', color: '#fff' }
                      : { backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-muted)' }
                  }
                  className="rounded-full px-3 py-1.5 text-xs font-medium shrink-0 transition-colors"
                >
                  {MEAL_SLOT_LABELS[s]}
                </button>
              ))}
            </div>
          </div>

          {qaError && (
            <p
              style={{ color: '#ef4444', backgroundColor: 'var(--bg-card)', border: '1px solid #ef4444' }}
              className="text-sm rounded-xl px-4 py-3"
            >
              {qaError}
            </p>
          )}

          <button
            type="button"
            onClick={handleQuickAdd}
            disabled={qaSubmitting}
            style={{ backgroundColor: 'var(--accent)', opacity: qaSubmitting ? 0.5 : 1 }}
            className="vm-btn w-full py-4 text-sm font-semibold text-white transition-opacity"
          >
            {qaSubmitting ? 'Logging…' : 'Log It'}
          </button>
        </div>
      )}
    </main>
  )
}
