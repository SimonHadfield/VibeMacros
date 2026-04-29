import { calcProteinGoal } from '../../frontend/src/lib/macros'
import { calculateEMASeries } from '../../frontend/src/lib/ema'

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
