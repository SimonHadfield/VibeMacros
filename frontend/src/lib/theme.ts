import type { AccentTheme } from './pocketbase'

const ACCENT_HEX: Record<AccentTheme, string> = {
  electric_blue: '#3B82F6',
  soft_violet:   '#A78BFA',
  coral:         '#F97316',
  infrared:      '#EF4444',
  matrix:        '#22C55E',
  coral_burn:    '#F97316',
  arctic:        '#67E8F9',
  gunmetal:      '#9CA3AF',
}

export function injectTheme(theme: AccentTheme): void {
  if (typeof document === 'undefined') return
  const hex = ACCENT_HEX[theme] ?? ACCENT_HEX.electric_blue
  document.documentElement.style.setProperty('--accent', hex)
}
