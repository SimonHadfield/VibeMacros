import type { AccentTheme } from './pocketbase'

const ACCENT_HEX: Record<AccentTheme, string> = {
  electric_blue: '#3B82F6',
  soft_violet:   '#A78BFA',
  coral:         '#F97316',
  infrared:      '#EF4444',
  matrix:        '#22C55E',
  coral_burn:    '#FB923C',
  arctic:        '#67E8F9',
  gunmetal:      '#9CA3AF',
}

export const THEME_STORAGE_KEY = 'vibemacros_theme'
export const COUNTRY_STORAGE_KEY = 'vibemacros_country'

export function getPersistedCountry(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const val = localStorage.getItem(COUNTRY_STORAGE_KEY)
    if (val && typeof val === 'string' && val.trim()) return val.trim().toUpperCase()
  } catch {
    // Ignore storage access errors
  }
  return null
}

export function persistCountry(country: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(COUNTRY_STORAGE_KEY, country.trim().toUpperCase())
  } catch {
    // Ignore storage access errors
  }
}

export function getPersistedTheme(): AccentTheme | null {
  if (typeof window === 'undefined') return null
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY)
    if (val && val in ACCENT_HEX) return val as AccentTheme
  } catch {
    // Ignore storage access errors
  }
  return null
}

export function persistTheme(theme: AccentTheme): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage access errors
  }
}

export function injectTheme(theme: AccentTheme): void {
  if (typeof document === 'undefined') return
  const hex = ACCENT_HEX[theme] ?? ACCENT_HEX.electric_blue
  document.documentElement.style.setProperty('--accent', hex)
  persistTheme(theme)
}
