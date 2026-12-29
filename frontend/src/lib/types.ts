export type AccentTheme =
  | 'electric_blue'
  | 'soft_violet'
  | 'coral'
  | 'infrared'
  | 'matrix'
  | 'coral_burn'
  | 'arctic'
  | 'gunmetal'

export interface RecordModel {
  id: string
  created: string
  updated: string
  collectionId: string
  collectionName: string
  [key: string]: any
}

export interface UserProfile extends RecordModel {
  email: string
  display_name: string
  accent_theme: AccentTheme
  country?: string
  sex: 'male' | 'female'
  height_cm?: number
  dob?: string
  protein_goal_method: 'g_per_kg' | 'g_per_lb' | 'fixed_grams'
  protein_goal_value: number
  ema_span_default: number
  cycle_tracking_enabled?: boolean
  cycle_day1_date?: string
  show_in_partner_dashboard?: boolean
  cardio_target_minutes?: number
  cardio_default_speed_kph?: number
  cardio_default_incline_pct?: 0 | 5 | 10
}

export interface CardioTargetSettings {
  cardio_target_minutes: number
  cardio_default_speed_kph: number
  cardio_default_incline_pct: 0 | 5 | 10
}

export interface Phase extends RecordModel {
  user: string
  name: string
  phase_type: 'bulk' | 'cut' | 'maintenance' | 'recomp'
  status: 'active' | 'completed' | 'archived'
  start_date: string
  end_date?: string
  goal_weight_kg?: number
  train_calories: number
  train_protein_g: number
  train_carbs_g?: number
  train_fat_g?: number
  rest_calories: number
  rest_protein_g: number
  rest_carbs_g?: number
  rest_fat_g?: number
  start_weight_kg?: number
  start_bf_pct?: number
  start_waist_cm?: number
  start_muscle_kg?: number
  cardio_target_minutes?: number
  cardio_default_speed_kph?: number
  cardio_default_incline_pct?: number
  notes?: string
}

export interface WeightLog extends RecordModel {
  user: string
  phase?: string
  date: string
  weight_kg: number
  trend_weight_kg?: number
  ema_span_used?: number
  bf_pct?: number
  waist_cm?: number
  muscle_kg?: number
  is_cycle_day1?: boolean
  notes?: string
}

export interface WeightLogInput {
  user: string
  phase?: string | null
  date: string
  weight_kg: number
  trend_weight_kg?: number | null
  ema_span_used?: number | null
  bf_pct?: number | null
  waist_cm?: number | null
  muscle_kg?: number | null
  is_cycle_day1?: boolean | null
  notes?: string | null
}

export interface PhaseInput {
  user: string
  name: string
  phase_type: 'bulk' | 'cut' | 'maintenance' | 'recomp'
  status: 'active' | 'completed' | 'archived'
  start_date: string
  end_date?: string | null
  goal_weight_kg?: number | null
  train_calories: number
  train_protein_g: number
  train_carbs_g?: number | null
  train_fat_g?: number | null
  rest_calories: number
  rest_protein_g: number
  rest_carbs_g?: number | null
  rest_fat_g?: number | null
  start_weight_kg?: number | null
  start_bf_pct?: number | null
  start_waist_cm?: number | null
  start_muscle_kg?: number | null
  notes?: string | null
  cardio_target_minutes?: number
  cardio_default_speed_kph?: number
  cardio_default_incline_pct?: 0 | 5 | 10
}

export interface MealLogInput {
  user: string
  phase?: string | null
  food_item?: string | null
  date: string
  meal_slot: 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'pre_workout' | 'post_workout'
  amount_g: number
  calories: number
  protein_g: number
  carbs_g?: number | null
  fat_g?: number | null
  quick_add_name?: string | null
  is_training_day?: boolean | null
  notes?: string | null
}

/**
 * Formats and sanitizes a WeightLog submission payload.
 * Ensures relational fields like phase and empty string optional fields are cleanly
 * omitted or set to undefined (preventing PocketBase 400 "Missing collection context" errors).
 */
export function formatWeightLogPayload(input: WeightLogInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user: input.user,
    date: input.date,
    weight_kg: input.weight_kg,
  }

  // Handle relational phase field: omit if empty, null, or undefined
  if (input.phase && typeof input.phase === 'string' && input.phase.trim() !== '') {
    payload.phase = input.phase.trim()
  }

  if (typeof input.trend_weight_kg === 'number' && !isNaN(input.trend_weight_kg)) {
    payload.trend_weight_kg = input.trend_weight_kg
  }

  if (typeof input.ema_span_used === 'number' && !isNaN(input.ema_span_used)) {
    payload.ema_span_used = input.ema_span_used
  }

  if (typeof input.is_cycle_day1 === 'boolean') {
    payload.is_cycle_day1 = input.is_cycle_day1
  }

  if (typeof input.bf_pct === 'number' && !isNaN(input.bf_pct)) {
    payload.bf_pct = input.bf_pct
  }

  if (typeof input.waist_cm === 'number' && !isNaN(input.waist_cm)) {
    payload.waist_cm = input.waist_cm
  }

  if (typeof input.muscle_kg === 'number' && !isNaN(input.muscle_kg)) {
    payload.muscle_kg = input.muscle_kg
  }

  if (typeof input.notes === 'string' && input.notes.trim() !== '') {
    payload.notes = input.notes.trim()
  }

  return payload
}

/**
 * Formats and sanitizes a Phase creation or update payload.
 * Validates required relational user context and strips empty or null optional fields.
 */
export function formatPhasePayload(input: PhaseInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user: input.user,
    name: input.name.trim(),
    phase_type: input.phase_type,
    status: input.status,
    start_date: input.start_date,
    train_calories: input.train_calories,
    train_protein_g: input.train_protein_g,
    rest_calories: input.rest_calories,
    rest_protein_g: input.rest_protein_g,
  }

  if (input.end_date && typeof input.end_date === 'string' && input.end_date.trim() !== '') {
    payload.end_date = input.end_date.trim()
  }

  if (typeof input.goal_weight_kg === 'number' && !isNaN(input.goal_weight_kg)) {
    payload.goal_weight_kg = input.goal_weight_kg
  }

  if (typeof input.train_carbs_g === 'number' && !isNaN(input.train_carbs_g)) {
    payload.train_carbs_g = input.train_carbs_g
  }

  if (typeof input.train_fat_g === 'number' && !isNaN(input.train_fat_g)) {
    payload.train_fat_g = input.train_fat_g
  }

  if (typeof input.rest_carbs_g === 'number' && !isNaN(input.rest_carbs_g)) {
    payload.rest_carbs_g = input.rest_carbs_g
  }

  if (typeof input.rest_fat_g === 'number' && !isNaN(input.rest_fat_g)) {
    payload.rest_fat_g = input.rest_fat_g
  }

  if (typeof input.start_weight_kg === 'number' && !isNaN(input.start_weight_kg)) {
    payload.start_weight_kg = input.start_weight_kg
  }

  if (typeof input.start_bf_pct === 'number' && !isNaN(input.start_bf_pct)) {
    payload.start_bf_pct = input.start_bf_pct
  }

  if (typeof input.start_waist_cm === 'number' && !isNaN(input.start_waist_cm)) {
    payload.start_waist_cm = input.start_waist_cm
  }

  if (typeof input.start_muscle_kg === 'number' && !isNaN(input.start_muscle_kg)) {
    payload.start_muscle_kg = input.start_muscle_kg
  }

  if (typeof input.notes === 'string' && input.notes.trim() !== '') {
    payload.notes = input.notes.trim()
  }

  if (typeof input.cardio_target_minutes === 'number' && !isNaN(input.cardio_target_minutes)) {
    payload.cardio_target_minutes = input.cardio_target_minutes
  }

  if (typeof input.cardio_default_speed_kph === 'number' && !isNaN(input.cardio_default_speed_kph)) {
    payload.cardio_default_speed_kph = input.cardio_default_speed_kph
  }

  if (typeof input.cardio_default_incline_pct === 'number' && [0, 5, 10].includes(input.cardio_default_incline_pct)) {
    payload.cardio_default_incline_pct = input.cardio_default_incline_pct
  }

  return payload
}

/**
 * Formats and sanitizes a MealLog submission payload.
 * Ensures relational fields like phase and food_item are omitted when empty or null,
 * preventing PocketBase 400 "Missing collection context" or foreign key errors.
 */
export function formatMealLogPayload(input: MealLogInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    user: input.user,
    date: input.date,
    meal_slot: input.meal_slot,
    amount_g: input.amount_g,
    calories: input.calories,
    protein_g: input.protein_g,
  }

  // Omit empty relational references
  if (input.phase && typeof input.phase === 'string' && input.phase.trim() !== '') {
    payload.phase = input.phase.trim()
  }

  if (input.food_item && typeof input.food_item === 'string' && input.food_item.trim() !== '') {
    payload.food_item = input.food_item.trim()
  }

  if (typeof input.carbs_g === 'number' && !isNaN(input.carbs_g)) {
    payload.carbs_g = input.carbs_g
  }

  if (typeof input.fat_g === 'number' && !isNaN(input.fat_g)) {
    payload.fat_g = input.fat_g
  }

  if (typeof input.quick_add_name === 'string' && input.quick_add_name.trim() !== '') {
    payload.quick_add_name = input.quick_add_name.trim()
  }

  if (typeof input.is_training_day === 'boolean') {
    payload.is_training_day = input.is_training_day
  }

  if (typeof input.notes === 'string' && input.notes.trim() !== '') {
    payload.notes = input.notes.trim()
  }

  return payload
}

/**
 * Builds a safe, parametrized PocketBase filter expression for food items search.
 * Searches across both food name and brand.
 */
export function buildFoodSearchFilter(query: string): string {
  const trimmed = query.trim()
  if (!trimmed) return ''
  const safeSearch = trimmed.replace(/'/g, "\\'")
  return `name ~ '${safeSearch}' || brand ~ '${safeSearch}'`
}

export interface FoodItem extends RecordModel {
  created_by: string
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

export interface MealLog extends RecordModel {
  user: string
  phase?: string
  food_item?: string
  date: string
  meal_slot: 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'pre_workout' | 'post_workout'
  amount_g: number
  calories: number
  protein_g: number
  carbs_g?: number
  fat_g?: number
  quick_add_name?: string
  is_training_day?: boolean
  notes?: string
  expand?: {
    food_item?: FoodItem
  }
}

export interface TrainingDay extends RecordModel {
  user: string
  phase?: string
  date: string
  is_training: boolean
  session_label?: string
}

export interface CardioLog extends RecordModel {
  user: string
  phase?: string
  date: string
  speed_kph: number
  incline_pct: number
  duration_minutes: number
  calories?: number
  notes?: string
}

export interface RecipeIngredient {
  id: string
  name: string
  brand?: string
  food_item_id?: string
  barcode?: string
  grams: number
  calories_per_100g: number
  protein_per_100g: number
  carbs_per_100g: number
  fat_per_100g: number
}

export interface Recipe {
  id: string
  user: string
  name: string
  ingredients: RecipeIngredient[]
  raw_total_weight_g: number
  cooked_weight_g?: number
  servings_count?: number
  notes?: string
  created: string
  updated: string
}

export interface ServingPreset {
  id: string
  label: string
  grams: number
}

export interface PinnedFood {
  key: string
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
  pinnedAt: number
}

export interface StandaloneTargets {
  train_calories: number
  train_protein_g: number
  train_carbs_g?: number | null
  train_fat_g?: number | null
  rest_calories: number
  rest_protein_g: number
  rest_carbs_g?: number | null
  rest_fat_g?: number | null
}

export interface PhaseLocalExtras {
  goal_weight_kg?: number
  cardio_target_minutes?: number
  cardio_default_speed_kph?: number
  cardio_default_incline_pct?: 0 | 5 | 10
}

export interface PhaseEditInput {
  name?: string
  phase_type?: Phase['phase_type']
  start_date?: string
  goal_weight_kg?: number | null
  train_calories?: number
  train_protein_g?: number
  train_carbs_g?: number | null
  train_fat_g?: number | null
  rest_calories?: number
  rest_protein_g?: number
  rest_carbs_g?: number | null
  rest_fat_g?: number | null
  cardio_target_minutes?: number
  cardio_default_speed_kph?: number
  cardio_default_incline_pct?: 0 | 5 | 10
}

const ZERO_ALLOWED_MACRO_FIELDS = new Set([
  'calories',
  'protein_g',
  'carbs_g',
  'fat_g',
  'calories_per_100g',
  'protein_per_100g',
  'carbs_per_100g',
  'fat_per_100g',
  'fibre_per_100g',
])

function extractPocketBaseResponseObject(err: unknown): Record<string, unknown> | null {
  if (!err || typeof err !== 'object') return null
  const record = err as Record<string, unknown>
  if (record.data && typeof record.data === 'object') {
    return record.data as Record<string, unknown>
  }
  if (record.response && typeof record.response === 'object') {
    return record.response as Record<string, unknown>
  }
  return null
}

/**
 * Formats PocketBase ClientResponseError validation errors into readable text
 * (e.g. "protein_g: Cannot be blank.") instead of the generic "Failed to create record.".
 */
export function formatPocketBaseError(err: unknown, fallback = 'Request failed'): string {
  const dataObj = extractPocketBaseResponseObject(err)
  if (dataObj) {
    const nested =
      dataObj.data && typeof dataObj.data === 'object'
        ? (dataObj.data as Record<string, unknown>)
        : dataObj

    const fieldErrors: string[] = []
    for (const [field, detail] of Object.entries(nested)) {
      if (
        detail &&
        typeof detail === 'object' &&
        typeof (detail as { message?: unknown }).message === 'string'
      ) {
        const message = ((detail as { message: string }).message || '').trim()
        if (message) {
          fieldErrors.push(`${field}: ${message}`)
        }
      }
    }

    if (fieldErrors.length > 0) {
      return fieldErrors.join('; ')
    }

    if (typeof dataObj.message === 'string' && dataObj.message.trim() !== '') {
      return dataObj.message.trim()
    }
  }

  if (err instanceof Error && err.message.trim() !== '') {
    return err.message.trim()
  }

  return fallback
}

/**
 * When a remote PocketBase server still has `required: true` ("Nonempty") on a
 * numeric macro field, PocketBase rejects `0` with HTTP 400 `validation_required`.
 * Returns a shallow-copied payload with only those offending zero fields nudged to
 * `0.001`, or `null` for any other error so unrelated validation errors surface.
 */
export function patchZeroRequiredMacroFields(
  payload: Record<string, unknown>,
  err: unknown
): Record<string, unknown> | null {
  if (!err || typeof err !== 'object') return null
  const record = err as Record<string, unknown>
  const dataObj = extractPocketBaseResponseObject(err)
  const status =
    typeof record.status === 'number'
      ? record.status
      : typeof dataObj?.code === 'number'
      ? dataObj.code
      : null

  if (status !== 400 || !dataObj) return null
  const fieldMap = dataObj.data
  if (!fieldMap || typeof fieldMap !== 'object' || Array.isArray(fieldMap)) return null

  const entries = Object.entries(fieldMap as Record<string, unknown>)
  if (entries.length === 0) return null

  const patched: Record<string, unknown> = { ...payload }
  for (const [field, detail] of entries) {
    if (!ZERO_ALLOWED_MACRO_FIELDS.has(field)) return null
    if (!detail || typeof detail !== 'object') return null
    const code = (detail as { code?: unknown }).code
    if (code !== 'validation_required') return null
    if (payload[field] !== 0) return null
    patched[field] = 0.001
  }

  return patched
}
