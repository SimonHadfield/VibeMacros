import PocketBase from 'pocketbase'
import { localStore, GUEST_USER_ID, DEFAULT_GUEST_PROFILE } from './local-storage'
import { patchZeroRequiredMacroFields } from './types'

export const pb = new PocketBase(
  process.env.NEXT_PUBLIC_POCKETBASE_URL ?? 'http://localhost:8090'
)

// Disable auto-cancellation so hook unmounts don't abort in-flight requests
pb.autoCancellation(false)

/**
 * Health check helper to verify if the remote PocketBase server is reachable.
 * Useful before attempting network sync or when operating in offline/guest mode.
 */
export async function isServerReachable(timeoutMs: number = 2500): Promise<boolean> {
  try {
    const controller = new AbortController()
    const id = setTimeout(() => controller.abort(), timeoutMs)
    const baseUrl = process.env.NEXT_PUBLIC_POCKETBASE_URL ?? 'http://localhost:8090'
    const res = await fetch(`${baseUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    })
    clearTimeout(id)
    return res.ok
  } catch {
    return false
  }
}

/**
 * Foundational wrapper supporting offline read/write fallbacks for PocketBase calls.
 * If PocketBase is offline or running in guest mode, executes offlineFallback.
 */
export async function withOfflineFallback<T>(
  onlineAction: () => Promise<T>,
  offlineFallback: () => Promise<T> | T
): Promise<T> {
  if (localStore.isGuestMode() || !pb.authStore.isValid) {
    return offlineFallback()
  }

  try {
    return await onlineAction()
  } catch (err) {
    // If network or server error, gracefully fall back to local offline storage
    console.warn('[OfflineFallback] Network call failed, utilizing offline fallback:', err)
    return offlineFallback()
  }
}

/**
 * Builds a safe, parametrized PocketBase filter expression for food items search.
 * Searches across both food name and brand.
 */
export function buildFoodSearchFilter(query: string): string {
  const trimmed = query.trim()
  if (!trimmed) return ''
  return pb.filter('name ~ {:q} || brand ~ {:q}', { q: trimmed })
}

/**
 * Creates a PocketBase record, retrying once with `0.001` only when the remote
 * server rejects a legitimate `0` macro value due to `required: true`.
 */
export async function createRecordAllowingZeroMacros<T = Record<string, unknown>>(
  collectionName: string,
  payload: Record<string, unknown>
): Promise<T> {
  try {
    return (await pb.collection(collectionName).create(payload)) as T
  } catch (err) {
    const patched = patchZeroRequiredMacroFields(payload, err)
    if (patched) {
      return (await pb.collection(collectionName).create(patched)) as T
    }
    throw err
  }
}

/**
 * Updates a PocketBase record, retrying once with `0.001` only when the remote
 * server rejects a legitimate `0` macro value due to `required: true`.
 */
export async function updateRecordAllowingZeroMacros<T = Record<string, unknown>>(
  collectionName: string,
  id: string,
  payload: Record<string, unknown>
): Promise<T> {
  try {
    return (await pb.collection(collectionName).update(id, payload)) as T
  } catch (err) {
    const patched = patchZeroRequiredMacroFields(payload, err)
    if (patched) {
      return (await pb.collection(collectionName).update(id, patched)) as T
    }
    throw err
  }
}

// Re-export domain types, local storage, and payload formatting helpers
export * from './types'
export * from './local-storage'
