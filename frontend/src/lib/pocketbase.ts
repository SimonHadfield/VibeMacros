import PocketBase from 'pocketbase'
import type { RecordModel } from 'pocketbase'

export const pb = new PocketBase(
  process.env.NEXT_PUBLIC_POCKETBASE_URL ?? 'http://localhost:8090'
)

// Disable auto-cancellation so hook unmounts don't abort in-flight requests
pb.autoCancellation(false)

// ---------------------------------------------------------------------------
// Theme
// ---------------------------------------------------------------------------
export type AccentTheme =
  | 'electric_blue'
  | 'soft_violet'
  | 'coral'
  | 'infrared'
  | 'matrix'
  | 'coral_burn'
  | 'arctic'
  | 'gunmetal'

// ---------------------------------------------------------------------------
// Collection interfaces — mirror pb_migrations schemas exactly
// ---------------------------------------------------------------------------

export interface UserProfile extends RecordModel {
  email: string
  display_name: string
  accent_theme: AccentTheme
  sex: 'male' | 'female'
  height_cm?: number
  dob?: string
  protein_goal_method: 'g_per_kg' | 'g_per_lb' | 'fixed_grams'
  protein_goal_value: number
  ema_span_default: number
  cycle_tracking_enabled?: boolean
  cycle_day1_date?: string
  show_in_partner_dashboard?: boolean
}

export interface Phase extends RecordModel {
  user: string
  name: string
  phase_type: 'bulk' | 'cut' | 'maintenance' | 'recomp'
  status: 'active' | 'completed' | 'archived'
  start_date: string
  end_date?: string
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
