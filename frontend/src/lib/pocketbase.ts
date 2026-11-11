import PocketBase from 'pocketbase'

export const pb = new PocketBase(
  process.env.NEXT_PUBLIC_POCKETBASE_URL ?? 'http://localhost:8090'
)

// Disable auto-cancellation so hook unmounts don't abort in-flight requests
pb.autoCancellation(false)

/**
 * Builds a safe, parametrized PocketBase filter expression for food items search.
 * Searches across both food name and brand.
 */
export function buildFoodSearchFilter(query: string): string {
  const trimmed = query.trim()
  if (!trimmed) return ''
  return pb.filter('name ~ {:q} || brand ~ {:q}', { q: trimmed })
}

// Re-export domain types and payload formatting helpers
export * from './types'
