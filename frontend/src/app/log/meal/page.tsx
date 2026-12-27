'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import { pb, formatMealLogPayload, buildFoodSearchFilter, localStore, GUEST_USER_ID } from '@/lib/pocketbase'
import type { FoodItem, MealLog } from '@/lib/pocketbase'
import { getPersistedCountry } from '@/lib/theme'
import { scaleMacros } from '@/lib/macros'
import type { MacroTotals } from '@/lib/macros'
import {
  fetchProductByBarcode,
  searchOpenFoodFacts,
  getCachedBarcodeProduct,
  cacheBarcodeProduct,
  getRecentCachedOffFoods,
  type ExternalFoodItem,
} from '@/lib/open-food-facts'
import { BarcodeScanner } from '@/components/barcode-scanner'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type Mode = 'search' | 'scan' | 'recent' | 'quick_add'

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

function todayDateString(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function defaultMealSlot(): MealLog['meal_slot'] {
  const total = new Date().getHours() * 60 + new Date().getMinutes()
  if (total >= 300 && total <= 630)  return 'breakfast'  // 05:00–10:30
  if (total >= 631 && total <= 840)  return 'lunch'       // 10:31–14:00
  if (total >= 841 && total <= 1080) return 'snack'       // 14:01–18:00
  if (total >= 1081 && total <= 1260) return 'dinner'     // 18:01–21:00
  return 'snack'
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
        { label: 'Protein', value: `${Math.round(macros.protein_g)}g`, accent: true },
        { label: 'Calories', value: String(Math.round(macros.calories)), accent: false },
        { label: 'Carbs', value: `${Math.round(macros.carbs_g)}g`, accent: false },
        { label: 'Fat', value: `${Math.round(macros.fat_g)}g`, accent: false },
      ].map(({ label, value, accent }) => (
        <div key={label} className="text-center">
          <p
            style={{ color: accent ? 'var(--accent)' : 'var(--text-primary)' }}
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
  onLog: (food: UnifiedFoodItem, grams: number, slot: MealLog['meal_slot']) => Promise<void>
  isLogging: boolean
}
function ServingPanel({ food, onLog, isLogging }: ServingPanelProps) {
  const [grams, setGrams] = useState(String(food.default_serving_g ?? 100))
  const [slot, setSlot] = useState<MealLog['meal_slot']>(defaultMealSlot())
  const slotRef = useRef<HTMLDivElement>(null)

  const parsedGrams = parseFloat(grams)
  const gramsValid = !isNaN(parsedGrams) && parsedGrams > 0
  const preview = gramsValid
    ? scaleMacros(foodToScaleInput(food), parsedGrams)
    : null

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
          <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/30 shrink-0">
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
      <div className="flex items-center gap-3 mb-3 mt-2">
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

      {preview && <MacroPreview macros={preview} />}

      {/* Meal slot selector */}
      <div ref={slotRef} className="flex gap-2 mt-4 overflow-x-auto pb-1">
        {MEAL_SLOTS.map((s) => (
          <button
            key={s}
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
        onClick={() => gramsValid && onLog(food, parsedGrams, slot)}
        disabled={isLogging || !gramsValid}
        style={{
          backgroundColor: 'var(--accent)',
          opacity: isLogging || !gramsValid ? 0.5 : 1,
        }}
        className="w-full rounded-xl py-3.5 text-sm font-semibold text-white mt-4 transition-opacity"
      >
        {isLogging ? 'Logging…' : 'Log It'}
      </button>
    </div>
  )
}

interface FoodListItemProps {
  food: UnifiedFoodItem
  isSelected: boolean
  onSelect: (food: UnifiedFoodItem) => void
}
function FoodListItem({ food, isSelected, onSelect }: FoodListItemProps) {
  return (
    <button
      onClick={() => onSelect(food)}
      style={{
        backgroundColor: isSelected ? 'var(--bg-secondary)' : 'var(--bg-card)',
        border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--border)'}`,
      }}
      className="w-full rounded-xl px-4 py-3 text-left transition-colors"
    >
      <div className="flex items-center justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p style={{ color: 'var(--text-primary)' }} className="text-sm font-medium truncate">
              {food.name}
            </p>
            {food.source === 'open_food_facts' && (
              <span className="text-[9px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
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
          <p style={{ color: 'var(--accent)' }} className="text-sm font-semibold tabular-nums">
            {food.protein_per_100g}g P
          </p>
          <p style={{ color: 'var(--text-muted)' }} className="text-xs tabular-nums">
            {food.calories_per_100g} kcal /100g
          </p>
        </div>
      </div>
    </button>
  )
}

// ---------------------------------------------------------------------------
// Main page component
// ---------------------------------------------------------------------------
export default function MealLogPage() {
  const router = useRouter()
  const { user } = useAuth()
  const { activePhase, isTrainingDay } = usePhase()

  const [mode, setMode] = useState<Mode>('search')
  const [selectedFood, setSelectedFood] = useState<UnifiedFoodItem | null>(null)
  const [isLogging, setIsLogging] = useState(false)
  const [logError, setLogError] = useState<string | null>(null)

  // ── SEARCH STATE ──
  const [query, setQuery] = useState('')
  const [localResults, setLocalResults] = useState<FoodItem[]>([])
  const [offResults, setOffResults] = useState<ExternalFoodItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)
  const searchInputRef = useRef<HTMLInputElement>(null)

  // ── SCANNER STATE ──
  const [showScanner, setShowScanner] = useState(false)
  const [isLookingUpBarcode, setIsLookingUpBarcode] = useState(false)
  const [scannerNotification, setScannerNotification] = useState<string | null>(null)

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
  const [qaSlot, setQaSlot]         = useState<MealLog['meal_slot']>(defaultMealSlot())
  const [qaBarcode, setQaBarcode]   = useState<string | undefined>()
  const [qaSubmitting, setQaSubmitting] = useState(false)
  const [qaError, setQaError]       = useState<string | null>(null)

  // Auto-focus search input on mount
  useEffect(() => {
    if (mode === 'search') {
      searchInputRef.current?.focus()
    }
  }, [mode])

  // Load locally cached OFF barcode foods on mount for offline quick-reuse
  useEffect(() => {
    setCachedFoods(getRecentCachedOffFoods(10))
  }, [])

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

  // Explicit submit-driven hybrid search (Local PocketBase + Open Food Facts)
  // Avoids search-as-you-type requests to protect the Open Food Facts API.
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

        // 1. Search local PocketBase library (or guest local food items)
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

        // 2. Search Open Food Facts if query is at least 2 characters (cache-first)
        const countryCode = getPersistedCountry() || user.country || 'UK'
        const offPromise =
          cleanQuery.length >= 2
            ? searchOpenFoodFacts(cleanQuery, 20, countryCode).catch(() => [] as ExternalFoodItem[])
            : Promise.resolve([] as ExternalFoodItem[])

        const [localRes, offRes] = await Promise.all([localPromise, offPromise])

        setLocalResults(localRes)
        // Filter out Open Food Facts items if already present in local results by name/barcode
        const localNames = new Set(localRes.map((f) => f.name.toLowerCase().trim()))
        const filteredOff = offRes.filter((item) => !localNames.has(item.name.toLowerCase().trim()))
        setOffResults(filteredOff)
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

  // Handle Mode changes
  const handleModeChange = (m: Mode) => {
    if (m === 'scan') {
      setShowScanner(true)
      return
    }
    setMode(m)
    setSelectedFood(null)
    setLogError(null)
    setScannerNotification(null)
  }

  const handleSelectFood = (food: UnifiedFoodItem) => {
    const isSame = selectedFood?.id
      ? selectedFood.id === food.id
      : selectedFood?.name === food.name && selectedFood?.barcode === food.barcode

    setSelectedFood(isSame ? null : food)
    setLogError(null)
  }

  // ── Log a food item (Local or Open Food Facts with Auto-Caching) ──
  const handleLogFood = useCallback(
    async (food: UnifiedFoodItem, grams: number, slot: MealLog['meal_slot']) => {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
      const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
      if (!isGuest && (!currentUserId || !pb.authStore.isValid)) {
        setLogError('Session expired. Please log in again.')
        return
      }
      setIsLogging(true)
      setLogError(null)

      try {
        // Persist barcoded foods in the device OFF cache so they never need re-fetching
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
          setCachedFoods(getRecentCachedOffFoods(10))
        }

        let foodItemId = food.id

        if (isGuest) {
          const macros = scaleMacros(foodToScaleInput(food), grams)
          if (!foodItemId) {
            const guestFood: FoodItem = {
              id: `guest-food-${Date.now()}`,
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

          const guestMealLog: MealLog = {
            id: `guest-meal-${Date.now()}`,
            collectionId: 'meal_logs',
            collectionName: 'meal_logs',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            user: GUEST_USER_ID,
            phase: activePhase?.id,
            food_item: foodItemId,
            date: `${todayDateString()} 00:00:00`,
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
          }
          localStore.saveMealLog(guestMealLog)
          router.push('/dashboard')
          return
        }

        // If from Open Food Facts and not yet saved in PocketBase, cache it now
        if (!foodItemId) {
          // Check if it was already saved previously with this barcode
          if (food.barcode) {
            try {
              const existing = await pb.collection('food_items').getList(1, 1, {
                filter: pb.filter('barcode = {:barcode}', { barcode: food.barcode }),
              })
              if (existing.items.length > 0) {
                foodItemId = existing.items[0].id
              }
            } catch {
              // Ignore lookup error and proceed to create
            }
          }

          // If still no ID, create in PocketBase
          if (!foodItemId) {
            const created = await pb.collection('food_items').create({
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

        const macros = scaleMacros(foodToScaleInput(food), grams)

        const payload = formatMealLogPayload({
          user: currentUserId,
          phase: activePhase?.id,
          food_item: foodItemId,
          date: `${todayDateString()} 00:00:00`,
          meal_slot: slot,
          amount_g: grams,
          calories: macros.calories,
          protein_g: macros.protein_g,
          carbs_g: macros.carbs_g,
          fat_g: macros.fat_g,
          is_training_day: isTrainingDay,
        })

        const createdMeal = (await pb.collection('meal_logs').create(payload)) as MealLog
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
        setLogError(err instanceof Error ? err.message : 'Failed to log meal')
      } finally {
        setIsLogging(false)
      }
    },
    [user, activePhase, isTrainingDay, router]
  )

  // ── Barcode Detection Handler ──
  const handleBarcodeScanned = async (barcode: string) => {
    setIsLookingUpBarcode(true)
    setScannerNotification(null)

    try {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid

      // 1. Check local food library first (guest localStore or PocketBase)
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
          // Local lookup failed or user unauthenticated — fallback to device cache / Open Food Facts
        }
      }

      // 2. Check persistent device localStorage cache (zero network calls)
      const cachedProduct = getCachedBarcodeProduct(barcode)
      if (cachedProduct) {
        setSelectedFood(cachedProduct)
        setShowScanner(false)
        setMode('search')
        setScannerNotification(`Found in device cache: ${cachedProduct.name}`)
        return
      }

      // 3. Query Open Food Facts API (automatically caches status === 1 results)
      const offProduct = await fetchProductByBarcode(barcode)
      if (offProduct) {
        setCachedFoods(getRecentCachedOffFoods(10))
        setSelectedFood(offProduct)
        setShowScanner(false)
        setMode('search')
        setScannerNotification(`Found in Open Food Facts: ${offProduct.name}`)
        return
      }

      // 4. Not found anywhere -> prompt Quick Add with barcode attached
      setShowScanner(false)
      setMode('quick_add')
      setQaBarcode(barcode)
      setScannerNotification(`Barcode ${barcode} not found in database. You can quick-add it below.`)
    } catch (err) {
      setShowScanner(false)
      setScannerNotification(`Error searching for barcode: ${err instanceof Error ? err.message : 'Lookup failed'}`)
    } finally {
      setIsLookingUpBarcode(false)
    }
  }

  // ── Quick Add submit ──
  const handleQuickAdd = async () => {
    const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
    const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
    if (!isGuest && (!currentUserId || !pb.authStore.isValid)) {
      setQaError('Session expired. Please log in again.')
      return
    }
    if (!qaName.trim()) { setQaError('Name is required'); return }
    if (!qaCalories || !qaProtein) { setQaError('Calories and protein are required'); return }

    const grams = qaGrams.trim() ? parseFloat(qaGrams) : 100
    const calories = parseFloat(qaCalories)
    const protein  = parseFloat(qaProtein)
    const carbs    = qaCarbs.trim() ? parseFloat(qaCarbs) : 0
    const fat      = qaFat.trim()   ? parseFloat(qaFat)   : 0

    if (isNaN(calories) || isNaN(protein) || isNaN(grams) || grams <= 0) {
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

        const guestMealLog: MealLog = {
          id: `guest-meal-qa-${Date.now()}`,
          collectionId: 'meal_logs',
          collectionName: 'meal_logs',
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
          user: GUEST_USER_ID,
          phase: activePhase?.id,
          food_item: guestFood.id,
          quick_add_name: qaName.trim(),
          date: `${todayDateString()} 00:00:00`,
          meal_slot: qaSlot,
          amount_g: grams,
          calories,
          protein_g: protein,
          carbs_g: carbs,
          fat_g: fat,
          is_training_day: isTrainingDay,
          expand: {
            food_item: guestFood,
          },
        }
        localStore.saveMealLog(guestMealLog)
        router.push('/dashboard')
        return
      }

      const foodItem = await pb.collection('food_items').create({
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
        user: currentUserId,
        phase: activePhase?.id,
        food_item: foodItem.id,
        quick_add_name: qaName.trim(),
        date: `${todayDateString()} 00:00:00`,
        meal_slot: qaSlot,
        amount_g: grams,
        calories,
        protein_g: protein,
        carbs_g: carbs,
        fat_g: fat,
        is_training_day: isTrainingDay,
      })

      const createdMeal = (await pb.collection('meal_logs').create(payload)) as MealLog
      localStore.upsertCachedMeal(
        {
          ...createdMeal,
          expand: {
            food_item: foodItem as unknown as FoodItem,
          },
        },
        currentUserId
      )

      router.push('/dashboard')
    } catch (err) {
      setQaError(err instanceof Error ? err.message : 'Failed to log meal')
    } finally {
      setQaSubmitting(false)
    }
  }

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-24"
    >
      {/* Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          onScan={handleBarcodeScanned}
          onClose={() => setShowScanner(false)}
          isLookingUp={isLookingUpBarcode}
        />
      )}

      {/* Back link */}
      <div className="mb-5 flex items-center justify-between">
        <Link href="/dashboard" style={{ color: 'var(--text-muted)' }} className="text-sm">
          ← Back
        </Link>
      </div>

      <div className="flex items-center justify-between mb-5">
        <h1 style={{ color: 'var(--text-primary)' }} className="text-xl font-bold">
          Log Meal
        </h1>
        {/* Quick Barcode Trigger */}
        <button
          onClick={() => setShowScanner(true)}
          style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-white active:opacity-80 transition-opacity"
        >
          <span className="text-sm">📷</span>
          <span>Scan Barcode</span>
        </button>
      </div>

      {/* Mode selector */}
      <div
        style={{ backgroundColor: 'var(--bg-card)', border: '1px solid var(--border)' }}
        className="flex rounded-xl p-1 mb-5 gap-1"
      >
        {(['search', 'scan', 'recent', 'quick_add'] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => handleModeChange(m)}
            style={
              mode === m && m !== 'scan'
                ? { backgroundColor: 'var(--accent)', color: '#fff' }
                : { color: 'var(--text-muted)' }
            }
            className="flex-1 rounded-lg py-2 text-sm font-medium transition-colors"
          >
            {m === 'search' ? 'Search' : m === 'scan' ? '📷 Scan' : m === 'recent' ? 'Recent' : 'Quick Add'}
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
              className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-neutral-400 hover:text-white"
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
            className="rounded-xl px-4 py-3 text-sm font-semibold text-white shrink-0 transition-opacity"
          >
            {isSearching ? '…' : 'Search'}
          </button>
        </form>
      )}

      {/* Notification banner (e.g. from scanner) */}
      {scannerNotification && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
          }}
          className="text-xs rounded-xl px-4 py-3 mb-4 flex items-center justify-between"
        >
          <span>{scannerNotification}</span>
          <button
            onClick={() => setScannerNotification(null)}
            className="text-neutral-500 hover:text-white ml-2 text-sm"
          >
            ✕
          </button>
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
              Searching local foods & Open Food Facts…
            </p>
          )}

          {/* Selected Food Serving Panel (if any food is tapped) */}
          {selectedFood && (
            <div className="mb-4">
              <ServingPanel food={selectedFood} onLog={handleLogFood} isLogging={isLogging} />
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
                    onSelect={handleSelectFood}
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
                <span className="text-[10px] text-amber-400 font-normal">(tap to auto-save)</span>
              </p>
              <div className="flex flex-col gap-2">
                {offResults.map((food, idx) => (
                  <FoodListItem
                    key={food.barcode || `${food.name}-${idx}`}
                    food={food}
                    isSelected={selectedFood?.name === food.name && selectedFood?.barcode === food.barcode}
                    onSelect={handleSelectFood}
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
                onClick={() => {
                  setMode('quick_add')
                  setQaName(query.trim())
                }}
                style={{ backgroundColor: 'var(--accent)' }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white"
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
            !recentKeys.has(`nm:${f.name.toLowerCase().trim()}`)
        )

        if (recentFoods.length === 0 && uniqueCachedFoods.length === 0) {
          return (
            <div
              style={{
                backgroundColor: 'var(--bg-card)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
              className="rounded-2xl p-6 text-sm text-center"
            >
              No recent foods yet — search or scan to add your first meal
            </div>
          )
        }

        return (
          <div className="flex flex-col gap-4">
            {recentFoods.length > 0 && (
              <div className="flex flex-col gap-2">
                {recentFoods.map((food) => (
                  <div key={food.id}>
                    <FoodListItem
                      food={food}
                      isSelected={selectedFood?.id === food.id}
                      onSelect={handleSelectFood}
                    />
                    {selectedFood?.id === food.id && (
                      <ServingPanel food={food} onLog={handleLogFood} isLogging={isLogging} />
                    )}
                  </div>
                ))}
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
                          onSelect={handleSelectFood}
                        />
                        {isSelected && (
                          <ServingPanel food={food} onLog={handleLogFood} isLogging={isLogging} />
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

      {/* ── QUICK ADD MODE ── */}
      {mode === 'quick_add' && (
        <div className="flex flex-col gap-4">
          {qaBarcode && (
            <div className="p-3 rounded-xl bg-neutral-900 border border-neutral-800 text-xs text-neutral-400">
              Linking to barcode: <span className="font-mono text-white">{qaBarcode}</span>
            </div>
          )}

          {[
            { label: 'Name', value: qaName, setter: setQaName, type: 'text', required: true, placeholder: 'e.g. Oat porridge' },
            { label: 'Calories', value: qaCalories, setter: setQaCalories, type: 'number', required: true, placeholder: 'kcal' },
            { label: 'Protein g', value: qaProtein, setter: setQaProtein, type: 'number', required: true, placeholder: 'g' },
            { label: 'Carbs g', value: qaCarbs, setter: setQaCarbs, type: 'number', required: false, placeholder: 'g (optional)' },
            { label: 'Fat g', value: qaFat, setter: setQaFat, type: 'number', required: false, placeholder: 'g (optional)' },
            { label: 'Grams / serving', value: qaGrams, setter: setQaGrams, type: 'number', required: false, placeholder: '100' },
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
            onClick={handleQuickAdd}
            disabled={qaSubmitting}
            style={{ backgroundColor: 'var(--accent)', opacity: qaSubmitting ? 0.5 : 1 }}
            className="w-full rounded-xl py-4 text-sm font-semibold text-white transition-opacity"
          >
            {qaSubmitting ? 'Logging…' : 'Log It'}
          </button>
        </div>
      )}
    </main>
  )
}
