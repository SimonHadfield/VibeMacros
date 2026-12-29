'use client'

import { useState, useCallback, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'
import { usePhase } from '@/hooks/usePhase'
import {
  pb,
  formatMealLogPayload,
  formatPocketBaseError,
  createRecordAllowingZeroMacros,
  localStore,
  GUEST_USER_ID,
} from '@/lib/pocketbase'
import type { FoodItem, MealLog } from '@/lib/pocketbase'
import { scaleMacros } from '@/lib/macros'
import { RecipeManager, type RecipeLogFoodPayload } from '@/components/recipe-manager'

function todayDateString(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export default function RecipesPage() {
  const router = useRouter()
  const { user } = useAuth()
  const { activePhase, isTrainingDay } = usePhase()
  const [targetDate, setTargetDate] = useState<string>(() => todayDateString())
  const [isLogging, setIsLogging] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const d = params.get('date')
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      setTargetDate(d)
    }
  }, [])

  const handleLogRecipe = useCallback(
    async (food: RecipeLogFoodPayload, grams: number, slot: MealLog['meal_slot']) => {
      const isGuest = localStore.isGuestMode() || !pb.authStore.isValid
      const currentUserId = pb.authStore.model?.id || user?.id || (isGuest ? GUEST_USER_ID : undefined)
      if (!isGuest && (!currentUserId || !pb.authStore.isValid)) {
        setError('Session expired. Please log in again.')
        return
      }
      setIsLogging(true)
      setError(null)

      try {
        const macros = scaleMacros(
          {
            calories: food.calories_per_100g,
            protein_g: food.protein_per_100g,
            carbs_g: food.carbs_per_100g,
            fat_g: food.fat_per_100g,
          },
          grams
        )

        if (isGuest) {
          const guestFood: FoodItem = {
            id: `guest-recipe-${Date.now()}`,
            collectionId: 'food_items',
            collectionName: 'food_items',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            created_by: GUEST_USER_ID,
            name: food.name,
            calories_per_100g: food.calories_per_100g,
            protein_per_100g: food.protein_per_100g,
            carbs_per_100g: food.carbs_per_100g,
            fat_per_100g: food.fat_per_100g,
            default_serving_g: food.default_serving_g,
            serving_label: food.serving_label,
            source: 'manual',
          }
          localStore.saveFoodItem(guestFood)
          localStore.saveMealLog({
            id: `guest-meal-recipe-${Date.now()}`,
            collectionId: 'meal_logs',
            collectionName: 'meal_logs',
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
            user: GUEST_USER_ID,
            phase: activePhase?.id,
            food_item: guestFood.id,
            date: `${targetDate} 00:00:00`,
            meal_slot: slot,
            amount_g: grams,
            calories: macros.calories,
            protein_g: macros.protein_g,
            carbs_g: macros.carbs_g,
            fat_g: macros.fat_g,
            is_training_day: isTrainingDay,
            expand: { food_item: guestFood },
          })
          router.push('/dashboard')
          return
        }

        const createdFood = await createRecordAllowingZeroMacros<FoodItem>('food_items', {
          created_by: currentUserId,
          name: food.name,
          calories_per_100g: food.calories_per_100g,
          protein_per_100g: food.protein_per_100g,
          carbs_per_100g: food.carbs_per_100g,
          fat_per_100g: food.fat_per_100g,
          default_serving_g: food.default_serving_g,
          serving_label: food.serving_label,
          source: 'manual',
        })
        const payload = formatMealLogPayload({
          user: currentUserId!,
          phase: activePhase?.id,
          food_item: createdFood.id,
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
            expand: { food_item: createdFood },
          },
          currentUserId
        )
        router.push('/dashboard')
      } catch (err) {
        setError(formatPocketBaseError(err, 'Failed to log recipe'))
      } finally {
        setIsLogging(false)
      }
    },
    [user, activePhase, isTrainingDay, targetDate, router]
  )

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="max-w-lg mx-auto px-4 py-6 pb-32"
    >
      <div className="mb-5">
        <Link href="/log/meal" style={{ color: 'var(--text-muted)' }} className="text-sm">
          ← Back to Log Meal
        </Link>
      </div>
      <h1 style={{ color: 'var(--text-primary)' }} className="vm-heading text-xl mb-5">
        Recipes &amp; Saved Meals
      </h1>
      {error && (
        <p
          style={{ color: '#ef4444', backgroundColor: 'var(--bg-card)', border: '1px solid #ef4444' }}
          className="text-xs rounded-xl px-4 py-3 mb-4"
        >
          {error}
        </p>
      )}
      <RecipeManager defaultSlot="lunch" onLogRecipe={handleLogRecipe} isLogging={isLogging} />
    </main>
  )
}
