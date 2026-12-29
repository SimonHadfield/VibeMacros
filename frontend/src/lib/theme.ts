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

// ---------------------------------------------------------------------------
// Overhaul App Styles (data-theme on <html>)
// Coexists independently with AccentTheme (--accent).
// ---------------------------------------------------------------------------

export type AppTheme = 'default' | 'macrofactor' | 'cronometer' | 'bitebro'

export const APP_THEME_STORAGE_KEY = 'vibemacros_app_theme'

export const APP_THEMES: AppTheme[] = ['default', 'macrofactor', 'cronometer', 'bitebro']

export interface AppThemeMeta {
  id: AppTheme
  name: string
  subtitle: string
  bg: string
  card: string
  border: string
  text: string
  muted: string
  proteinBar: string
  calorieBar: string
  radius: string
}

export const APP_THEME_META: Record<AppTheme, AppThemeMeta> = {
  default: {
    id: 'default',
    name: 'Classic',
    subtitle: 'Original dark look',
    bg: '#0A0A0A',
    card: '#1C1C1C',
    border: '#2A2A2A',
    text: '#F5F5F5',
    muted: '#A3A3A3',
    proteinBar: '#3B82F6',
    calorieBar: '#3B82F6',
    radius: '12px',
  },
  macrofactor: {
    id: 'macrofactor',
    name: 'Data Dark',
    subtitle: 'Crisp & dense',
    bg: '#07090D',
    card: '#131820',
    border: '#222B38',
    text: '#F8FAFC',
    muted: '#8B97A8',
    proteinBar: '#38BDF8',
    calorieBar: '#2DD4BF',
    radius: '6px',
  },
  cronometer: {
    id: 'cronometer',
    name: 'Clinical',
    subtitle: 'Clean high-clarity',
    bg: '#F4F6F8',
    card: '#FFFFFF',
    border: '#D5DEE8',
    text: '#111827',
    muted: '#526071',
    proteinBar: '#059669',
    calorieBar: '#EA580C',
    radius: '10px',
  },
  bitebro: {
    id: 'bitebro',
    name: 'Bold Pop',
    subtitle: 'Soft & vibrant',
    bg: '#12101B',
    card: '#231E34',
    border: '#383052',
    text: '#F8F7FC',
    muted: '#AEA6C9',
    proteinBar: '#FF6B9D',
    calorieBar: '#FF9F43',
    radius: '16px',
  },
}

export function getPersistedAppTheme(): AppTheme {
  if (typeof window === 'undefined') return 'default'
  try {
    const val = window.localStorage.getItem(APP_THEME_STORAGE_KEY)
    if (val && APP_THEMES.includes(val as AppTheme)) {
      return val as AppTheme
    }
  } catch {
    // Ignore storage access errors
  }
  return 'default'
}

export function persistAppTheme(theme: AppTheme): void {
  if (typeof window === 'undefined') return
  try {
    const safe: AppTheme = APP_THEMES.includes(theme) ? theme : 'default'
    window.localStorage.setItem(APP_THEME_STORAGE_KEY, safe)
  } catch {
    // Ignore storage access errors
  }
}

export function applyAppTheme(theme: AppTheme): void {
  const safe: AppTheme = APP_THEMES.includes(theme) ? theme : 'default'
  if (typeof document !== 'undefined' && document.documentElement?.setAttribute) {
    document.documentElement.setAttribute('data-theme', safe)
  }
  persistAppTheme(safe)
}
