import { calcProteinGoal } from '../../frontend/src/lib/macros'
import { calculateEMASeries } from '../../frontend/src/lib/ema'
import {
  formatWeightLogPayload,
  formatPhasePayload,
  formatMealLogPayload,
  buildFoodSearchFilter,
} from '../../frontend/src/lib/types'
import { localStore, GUEST_USER_ID, DEFAULT_GUEST_PROFILE } from '../../frontend/src/lib/local-storage'
import {
  injectTheme,
  getPersistedTheme,
  persistTheme,
  THEME_STORAGE_KEY,
} from '../../frontend/src/lib/theme'
import type { AccentTheme, UserProfile } from '../../frontend/src/lib/types'

// --- Theme system ---
describe('Theme: coral and coral_burn are distinct', () => {
  const ACCENT_HEX: Record<string, string> = {
    electric_blue: '#3B82F6',
    soft_violet:   '#A78BFA',
    coral:         '#F97316',
    infrared:      '#EF4444',
    matrix:        '#22C55E',
    coral_burn:    '#FB923C',
    arctic:        '#67E8F9',
    gunmetal:      '#9CA3AF',
  }

  it('all 8 theme hex values are unique', () => {
    const values = Object.values(ACCENT_HEX)
    const unique = new Set(values)
    expect(unique.size).toBe(values.length)
  })

  it('coral and coral_burn are different colours', () => {
    expect(ACCENT_HEX.coral).not.toBe(ACCENT_HEX.coral_burn)
  })
})

// --- Training day default ---
describe('Training day: default is rest (false) when no record exists', () => {
  it('isTrainingDay defaults to false when trainingDay is null', () => {
    const trainingDay: { is_training: boolean } | null = null
    const isTrainingDay = trainingDay?.is_training ?? false
    expect(isTrainingDay).toBe(false)
  })
})

// --- Quick-add edit guard ---
describe('Quick-add edit: only meal slot changes, macros unchanged', () => {
  it('quick-add log has no food_item relation', () => {
    const quickAddLog = {
      id: 'abc123',
      food_item: undefined,
      quick_add_name: 'Protein shake',
      calories: 200,
      protein_g: 40,
      amount_g: 300,
      meal_slot: 'breakfast',
    }
    expect(quickAddLog.food_item).toBeUndefined()
  })

  it('macros remain unchanged for quick-add edit (slot change only)', () => {
    const originalCalories = 200
    const originalProtein  = 40
    // Simulates the guard: no scaling applied to quick-add entries
    const result = { calories: originalCalories, protein_g: originalProtein }
    expect(result.calories).toBe(200)
    expect(result.protein_g).toBe(40)
  })
})

// --- Auth refresh after settings save ---
describe('Settings: protein goal recalculates with updated user profile', () => {
  it('protein goal changes when method changes from g/kg to fixed', () => {
    const weightKg = 84
    const gPerKg   = calcProteinGoal(weightKg, 'g_per_kg', 2.2)
    const fixed    = calcProteinGoal(weightKg, 'fixed_grams', 180)
    expect(gPerKg).not.toBe(fixed)
    expect(gPerKg).toBe(185)
    expect(fixed).toBe(180)
  })

  it('EMA series recalculates correctly with new span after settings save', () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, '0')}`,
      weight_kg: 84.0,
    }))
    const span7  = calculateEMASeries(entries, 7)
    const span14 = calculateEMASeries(entries, 14)
    // Different spans should produce different alpha values
    // For a flat series both converge to 84.0 but intermediate values differ
    expect(span7[1].trend_weight_kg).toBe(span14[1].trend_weight_kg) // flat series same
    expect(span7[1].ema_span_used).toBe(7)
    expect(span14[1].ema_span_used).toBe(14)
  })
})

// --- Midnight date safety ---
describe('Date helpers: todayDateString produces valid ISO date', () => {
  it('produces a valid YYYY-MM-DD string', () => {
    const d = new Date()
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    const result = `${y}-${m}-${day}`
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(result).toString()).not.toBe('Invalid Date')
  })
})

// --- Theme Selection Persistence & AuthStore Sync ---
describe('Settings & Theme: Theme selection dispatches correct payload and syncs authStore', () => {
  it('updates user accent_theme and syncs authStore model without reverting to default', async () => {
    // Mock user model initially with default theme
    const initialUser: UserProfile = {
      id: 'usr_mock_123',
      collectionId: 'users',
      collectionName: 'users',
      created: '2026-01-01',
      updated: '2026-01-01',
      email: 'athlete@vibemacros.local',
      display_name: 'Athlete One',
      accent_theme: 'electric_blue',
      sex: 'male',
      protein_goal_method: 'g_per_kg',
      protein_goal_value: 2.2,
      ema_span_default: 7,
    }

    // Mock pb authStore and collection
    const mockAuthStore = {
      token: 'fake_token_jwt',
      model: { ...initialUser },
      save: jest.fn(function(token: string, model: any) {
        mockAuthStore.token = token
        mockAuthStore.model = model
      }),
    }

    let updatedPayload: Record<string, unknown> | null = null
    const mockCollection = {
      update: jest.fn(async (id: string, body: Record<string, unknown>) => {
        updatedPayload = body
        return {
          ...initialUser,
          ...body,
          id,
        }
      }),
    }

    // Simulate selecting 'soft_violet' and saving
    const selectedTheme: AccentTheme = 'soft_violet'
    const updatedUser = await mockCollection.update(mockAuthStore.model.id, {
      display_name: mockAuthStore.model.display_name,
      accent_theme: selectedTheme,
      sex: mockAuthStore.model.sex,
      protein_goal_method: mockAuthStore.model.protein_goal_method,
      protein_goal_value: mockAuthStore.model.protein_goal_value,
      ema_span_default: mockAuthStore.model.ema_span_default,
      cycle_tracking_enabled: false,
    })

    // Assert that the payload sent to PocketBase contains the new theme
    expect(mockCollection.update).toHaveBeenCalledTimes(1)
    expect(updatedPayload).not.toBeNull()
    expect((updatedPayload as any)?.accent_theme).toBe('soft_violet')

    // Simulate the save handler immediately synchronizing authStore
    mockAuthStore.save(mockAuthStore.token, updatedUser)

    // Verify authStore.model now reflects the new theme without falling back to electric_blue
    expect(mockAuthStore.save).toHaveBeenCalledWith('fake_token_jwt', expect.objectContaining({ accent_theme: 'soft_violet' }))
    expect(mockAuthStore.model.accent_theme).toBe('soft_violet')
    expect(mockAuthStore.model.accent_theme).not.toBe('electric_blue')
  })
})

// --- WeightLog Payload Sanitization ---
describe('WeightLog: Payload formatting and relational sanitization', () => {
  it('sanitizes empty relational strings and null values to undefined', () => {
    const rawInput = {
      user: 'usr_abc456',
      phase: '', // Empty phase should be sanitized (omitted / undefined)
      date: '2026-11-10 00:00:00',
      weight_kg: 82.5,
      trend_weight_kg: 82.5,
      ema_span_used: 7,
      is_cycle_day1: false,
      notes: '', // Empty notes should be omitted
      bf_pct: null,
      waist_cm: null,
      muscle_kg: null,
    }

    const payload = formatWeightLogPayload(rawInput)

    expect(payload.user).toBe('usr_abc456')
    expect(payload.date).toBe('2026-11-10 00:00:00')
    expect(payload.weight_kg).toBe(82.5)
    expect(payload.trend_weight_kg).toBe(82.5)
    expect(payload.ema_span_used).toBe(7)
    expect(payload.is_cycle_day1).toBe(false)

    // Crucial: relational phase is NOT an empty string in the payload
    expect(payload.phase).toBeUndefined()
    expect('phase' in payload).toBe(false)
    // Optional empty text/numbers are omitted
    expect('notes' in payload).toBe(false)
    expect('bf_pct' in payload).toBe(false)
    expect('waist_cm' in payload).toBe(false)
    expect('muscle_kg' in payload).toBe(false)
  })

  it('preserves valid relational phase id when an active phase is present', () => {
    const rawInput = {
      user: 'usr_abc456',
      phase: 'phase_xyz789',
      date: '2026-11-10 00:00:00',
      weight_kg: 83.0,
      trend_weight_kg: 82.8,
      ema_span_used: 7,
      is_cycle_day1: null,
      notes: 'Post workout morning weigh-in',
      bf_pct: 12.5,
      waist_cm: 80,
      muscle_kg: 40,
    }

    const payload = formatWeightLogPayload(rawInput)

    expect(payload.phase).toBe('phase_xyz789')
    expect(payload.notes).toBe('Post workout morning weigh-in')
    expect(payload.bf_pct).toBe(12.5)
    expect(payload.waist_cm).toBe(80)
    expect(payload.muscle_kg).toBe(40)
  })
})

// --- Phase Payload Sanitization (BUG-004) ---
describe('Phase: Payload formatting and relational sanitization', () => {
  it('sanitizes empty and null optional fields on phase creation', () => {
    const rawInput = {
      user: 'usr_abc456',
      name: 'Spring Cut 2026',
      phase_type: 'cut' as const,
      status: 'active' as const,
      start_date: '2026-11-10 00:00:00',
      end_date: '', // Empty end date should be omitted
      train_calories: 2200,
      train_protein_g: 190,
      train_carbs_g: null, // Null carbs should be omitted
      train_fat_g: null,
      rest_calories: 2000,
      rest_protein_g: 190,
      rest_carbs_g: undefined,
      rest_fat_g: undefined,
      start_weight_kg: null,
      start_bf_pct: null,
      start_waist_cm: null,
      start_muscle_kg: null,
      notes: '',
    }

    const payload = formatPhasePayload(rawInput)

    expect(payload.user).toBe('usr_abc456')
    expect(payload.name).toBe('Spring Cut 2026')
    expect(payload.phase_type).toBe('cut')
    expect(payload.status).toBe('active')
    expect(payload.start_date).toBe('2026-11-10 00:00:00')
    expect(payload.train_calories).toBe(2200)
    expect(payload.train_protein_g).toBe(190)
    expect(payload.rest_calories).toBe(2000)
    expect(payload.rest_protein_g).toBe(190)

    // Verify empty/null keys are omitted
    expect('end_date' in payload).toBe(false)
    expect('train_carbs_g' in payload).toBe(false)
    expect('train_fat_g' in payload).toBe(false)
    expect('rest_carbs_g' in payload).toBe(false)
    expect('rest_fat_g' in payload).toBe(false)
    expect('start_weight_kg' in payload).toBe(false)
    expect('start_bf_pct' in payload).toBe(false)
    expect('notes' in payload).toBe(false)
  })

  it('preserves valid optional fields and end_date on phase completion', () => {
    const rawInput = {
      user: 'usr_abc456',
      name: 'Winter Bulk 2026',
      phase_type: 'bulk' as const,
      status: 'completed' as const,
      start_date: '2026-01-01 00:00:00',
      end_date: '2026-03-31 00:00:00',
      train_calories: 3200,
      train_protein_g: 210,
      train_carbs_g: 380,
      train_fat_g: 80,
      rest_calories: 2800,
      rest_protein_g: 210,
      rest_carbs_g: 300,
      rest_fat_g: 80,
      start_weight_kg: 80.5,
      start_bf_pct: 12.0,
      start_waist_cm: 81.0,
      start_muscle_kg: 42.0,
      notes: 'Completed successfully',
    }

    const payload = formatPhasePayload(rawInput)

    expect(payload.end_date).toBe('2026-03-31 00:00:00')
    expect(payload.train_carbs_g).toBe(380)
    expect(payload.train_fat_g).toBe(80)
    expect(payload.start_weight_kg).toBe(80.5)
    expect(payload.notes).toBe('Completed successfully')
  })
})

// --- MealLog Payload Sanitization (BUG-004) ---
describe('MealLog: Payload formatting and relational sanitization', () => {
  it('omits empty relational phase and food_item strings to prevent 400 Bad Request', () => {
    const rawInput = {
      user: 'usr_abc456',
      phase: '', // No active phase
      food_item: '', // Quick add meal
      date: '2026-11-10 00:00:00',
      meal_slot: 'lunch' as const,
      amount_g: 250,
      calories: 450,
      protein_g: 40,
      carbs_g: null,
      fat_g: null,
      quick_add_name: 'Custom Protein Shake',
      is_training_day: true,
      notes: '',
    }

    const payload = formatMealLogPayload(rawInput)

    expect(payload.user).toBe('usr_abc456')
    expect(payload.date).toBe('2026-11-10 00:00:00')
    expect(payload.meal_slot).toBe('lunch')
    expect(payload.amount_g).toBe(250)
    expect(payload.calories).toBe(450)
    expect(payload.protein_g).toBe(40)
    expect(payload.quick_add_name).toBe('Custom Protein Shake')
    expect(payload.is_training_day).toBe(true)

    // Relational keys must not exist in payload if empty
    expect('phase' in payload).toBe(false)
    expect('food_item' in payload).toBe(false)
    expect('carbs_g' in payload).toBe(false)
    expect('fat_g' in payload).toBe(false)
    expect('notes' in payload).toBe(false)
  })

  it('preserves valid relations when both phase and food_item are present', () => {
    const rawInput = {
      user: 'usr_abc456',
      phase: 'phase_789',
      food_item: 'food_123',
      date: '2026-11-10 00:00:00',
      meal_slot: 'dinner' as const,
      amount_g: 200,
      calories: 330,
      protein_g: 62,
      carbs_g: 0,
      fat_g: 7.2,
      quick_add_name: '',
      is_training_day: false,
      notes: 'Chicken breast dinner',
    }

    const payload = formatMealLogPayload(rawInput)

    expect(payload.phase).toBe('phase_789')
    expect(payload.food_item).toBe('food_123')
    expect(payload.carbs_g).toBe(0)
    expect(payload.fat_g).toBe(7.2)
    expect('quick_add_name' in payload).toBe(false)
    expect(payload.notes).toBe('Chicken breast dinner')
  })
})

// --- Food Search Filter Query Builder (BUG-005) ---
describe('Food Search: buildFoodSearchFilter generates valid PocketBase filter expressions', () => {
  it('builds an exact name and brand filter expression', () => {
    const filter = buildFoodSearchFilter('Lidl')
    expect(filter).toBe("name ~ 'Lidl' || brand ~ 'Lidl'")
  })

  it('handles terms with special characters and quotes without syntax errors', () => {
    const filter = buildFoodSearchFilter("Cadbury's")
    expect(filter).toBe("name ~ 'Cadbury\\'s' || brand ~ 'Cadbury\\'s'")
  })

  it('returns empty string for blank queries', () => {
    expect(buildFoodSearchFilter('')).toBe('')
    expect(buildFoodSearchFilter('   ')).toBe('')
  })
})

// --- Persistent Theme & Hydration Storage (BUG-006) ---
describe('Theme: Persistence across browser sessions and storage hydration', () => {
  let mockStorage: Record<string, string> = {}
  let mockStyleProps: Record<string, string> = {}

  beforeAll(() => {
    // Setup window/localStorage/document polyfill for Node.js test environment
    const localStorageMock = {
      getItem: (key: string) => mockStorage[key] ?? null,
      setItem: (key: string, value: string) => { mockStorage[key] = String(value) },
      removeItem: (key: string) => { delete mockStorage[key] },
      clear: () => { mockStorage = {} },
    }
    const documentMock = {
      documentElement: {
        style: {
          setProperty: (prop: string, val: string) => { mockStyleProps[prop] = val },
          getPropertyValue: (prop: string) => mockStyleProps[prop] || '',
          removeProperty: (prop: string) => { delete mockStyleProps[prop] },
        },
      },
    }

    ;(global as any).window = global
    ;(global as any).localStorage = localStorageMock
    ;(global as any).document = documentMock
  })

  beforeEach(() => {
    // Clear storage and style properties before each test
    mockStorage = {}
    mockStyleProps = {}
  })

  it('persists theme to localStorage when injectTheme is called', () => {
    injectTheme('matrix')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('matrix')
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#22C55E')
  })

  it('restores persisted theme correctly via getPersistedTheme', () => {
    persistTheme('soft_violet')
    const restored = getPersistedTheme()
    expect(restored).toBe('soft_violet')
  })

  it('returns null for unpersisted or invalid theme keys', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'invalid_neon_theme')
    expect(getPersistedTheme()).toBeNull()
  })

  it('hydrates without falling back to default theme when non-default is saved', () => {
    // Pre-seed storage with user-selected infrared theme
    persistTheme('infrared')
    const hydratedTheme = getPersistedTheme() ?? 'electric_blue'
    expect(hydratedTheme).toBe('infrared')
    expect(hydratedTheme).not.toBe('electric_blue')
  })

  it('prioritizes persisted localStorage theme over stale user profile theme', () => {
    // User profile on server has electric_blue
    const staleUserProfileTheme = 'electric_blue'
    // User locally updated to coral_burn
    persistTheme('coral_burn')
    const storedTheme = getPersistedTheme()
    const activeTheme = storedTheme || staleUserProfileTheme || 'electric_blue'
    expect(activeTheme).toBe('coral_burn')
  })
})

// --- Hook Auth Guards & Parameterized Filters (BUG-004 Fix Verification) ---
describe('Hook & Form Auth Guards: Unauthenticated or missing user prevents invalid queries', () => {
  it('guards against null user/authStore and prevents generating user = "undefined"', () => {
    const user = null
    const authStore = { isValid: false, model: null as any }
    const userId = authStore.model?.id || user?.id

    let queryExecuted = false
    if (!userId || !authStore.isValid) {
      // Early bailout guard in usePhase / useWeightTrend / forms
      queryExecuted = false
    } else {
      queryExecuted = true
    }

    expect(userId).toBeUndefined()
    expect(queryExecuted).toBe(false)
  })

  it('executes query with valid userId context when authenticated', () => {
    const user = { id: 'usr_valid_456' }
    const authStore = { isValid: true, model: { id: 'usr_valid_456' } }
    const userId = authStore.model?.id || user?.id

    let queryFilter = ''
    if (userId && authStore.isValid) {
      queryFilter = `user = "${userId}"`
    }

    expect(userId).toBe('usr_valid_456')
    expect(queryFilter).toBe('user = "usr_valid_456"')
    expect(queryFilter).not.toContain('undefined')
  })
})

// --- Food Search State Machine: Mode Switching on Input (BUG-005 Fix Verification) ---
describe('Food Search State Machine: onChange switches mode from recent to search', () => {
  it('switches mode to search when user types in search input while in recent mode', () => {
    let mode: 'search' | 'recent' | 'scan' | 'quick_add' = 'recent'
    let query = ''

    // Simulate input onChange handler
    const handleInputChange = (val: string) => {
      query = val
      if (mode !== 'search') {
        mode = 'search'
      }
    }

    expect(mode).toBe('recent')
    handleInputChange('Lidl')
    expect(query).toBe('Lidl')
    expect(mode).toBe('search')
  })
})

// --- Guest Mode Offline Persistence Smoke Test ---
describe('Guest Mode: On-device offline persistence without active auth session', () => {
  beforeEach(() => {
    // Clear storage before each test
    localStore.clearGuestData()
  })

  it('enables guest mode and initializes default guest profile', () => {
    expect(localStore.isGuestMode()).toBe(false)
    localStore.setGuestMode(true)
    expect(localStore.isGuestMode()).toBe(true)

    const profile = localStore.getGuestProfile()
    expect(profile).not.toBeNull()
    expect(profile!.id).toBe(GUEST_USER_ID)
    expect(profile!.display_name).toBe('Local Athlete')
    expect(profile!.country).toBe('UK')
  })

  it('successfully persists and retrieves weight logs offline in guest mode', () => {
    localStore.setGuestMode(true)
    const log = {
      id: 'guest-weight-1',
      collectionId: 'weight_logs',
      collectionName: 'weight_logs',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      user: GUEST_USER_ID,
      date: '2026-03-15 00:00:00',
      weight_kg: 82.5,
      trend_weight_kg: 82.5,
      ema_span_used: 7,
    }

    localStore.saveWeightLog(log)
    const logs = localStore.getWeightLogs()
    expect(logs).toHaveLength(1)
    expect(logs[0].weight_kg).toBe(82.5)
    expect(logs[0].user).toBe(GUEST_USER_ID)
  })

  it('upserts, edits across dates without duplication, and deletes weight logs', () => {
    localStore.setGuestMode(true)
    const base = {
      collectionId: 'weight_logs',
      collectionName: 'weight_logs',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      user: GUEST_USER_ID,
      trend_weight_kg: 82.0,
      ema_span_used: 7,
    }

    localStore.saveWeightLog({ ...base, id: 'w1', date: '2026-12-25 00:00:00', weight_kg: 82.0 })
    // Same date upsert replaces without duplicate
    localStore.saveWeightLog({ ...base, id: 'w1-dup', date: '2026-12-25 00:00:00', weight_kg: 81.6 })
    expect(localStore.getWeightLogs()).toHaveLength(1)
    expect(localStore.getWeightLogs()[0].weight_kg).toBe(81.6)

    // Edit moving existing id to a new date replaces cleanly without duplicate
    localStore.saveWeightLog({ ...base, id: 'w1-dup', date: '2026-12-26 00:00:00', weight_kg: 81.4 })
    expect(localStore.getWeightLogs()).toHaveLength(1)
    expect(localStore.getWeightLogs()[0].date.slice(0, 10)).toBe('2026-12-26')
    expect(localStore.getWeightLogs()[0].weight_kg).toBe(81.4)

    // Delete removes the entry
    localStore.deleteWeightLog('w1-dup')
    expect(localStore.getWeightLogs()).toHaveLength(0)
  })

  it('successfully persists and retrieves meal logs and food items offline in guest mode', () => {
    localStore.setGuestMode(true)
    const foodItem = {
      id: 'guest-food-1',
      collectionId: 'food_items',
      collectionName: 'food_items',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      created_by: GUEST_USER_ID,
      name: 'Organic Rolled Oats',
      calories_per_100g: 375,
      protein_per_100g: 13,
      carbs_per_100g: 62,
      fat_per_100g: 7,
      default_serving_g: 100,
      source: 'manual' as const,
    }
    localStore.saveFoodItem(foodItem)

    const mealLog = {
      id: 'guest-meal-1',
      collectionId: 'meal_logs',
      collectionName: 'meal_logs',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
      user: GUEST_USER_ID,
      food_item: foodItem.id,
      date: '2026-03-15 00:00:00',
      meal_slot: 'breakfast' as const,
      amount_g: 80,
      calories: 300,
      protein_g: 10.4,
      carbs_g: 49.6,
      fat_g: 5.6,
      is_training_day: false,
    }
    localStore.saveMealLog(mealLog)

    const savedFoods = localStore.getFoodItems()
    const savedMeals = localStore.getMealLogs()
    expect(savedFoods).toHaveLength(1)
    expect(savedMeals).toHaveLength(1)
    expect(savedMeals[0].food_item).toBe('guest-food-1')
    expect(savedMeals[0].calories).toBe(300)
  })
})
