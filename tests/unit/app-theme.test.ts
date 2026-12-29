// =============================================================================
// tests/unit/app-theme.test.ts — Switchable overhaul app themes unit tests
// VibeMacros
// =============================================================================

import {
  APP_THEMES,
  APP_THEME_STORAGE_KEY,
  THEME_STORAGE_KEY,
  getPersistedAppTheme,
  persistAppTheme,
  applyAppTheme,
  getPersistedTheme,
  injectTheme,
} from '../../frontend/src/lib/theme'

describe('Overhaul AppTheme persistence and coexistence with AccentTheme', () => {
  let mockStorage: Record<string, string> = {}
  let mockAttrs: Record<string, string> = {}
  let mockStyleProps: Record<string, string> = {}

  const origWindow = (global as any).window
  const origLocalStorage = (global as any).localStorage
  const origDocument = (global as any).document

  beforeEach(() => {
    mockStorage = {}
    mockAttrs = {}
    mockStyleProps = {}

    const localStorageMock = {
      getItem: (key: string) => (key in mockStorage ? mockStorage[key] : null),
      setItem: (key: string, value: string) => { mockStorage[key] = String(value) },
      removeItem: (key: string) => { delete mockStorage[key] },
      clear: () => { mockStorage = {} },
    }
    const documentMock = {
      documentElement: {
        setAttribute: (name: string, value: string) => { mockAttrs[name] = value },
        getAttribute: (name: string) => mockAttrs[name] ?? null,
        style: {
          setProperty: (prop: string, val: string) => { mockStyleProps[prop] = val },
          getPropertyValue: (prop: string) => mockStyleProps[prop] || '',
        },
      },
    }

    ;(global as any).localStorage = localStorageMock
    ;(global as any).window = { localStorage: localStorageMock }
    ;(global as any).document = documentMock
  })

  afterEach(() => {
    if (origWindow === undefined) delete (global as any).window
    else (global as any).window = origWindow
    if (origLocalStorage === undefined) delete (global as any).localStorage
    else (global as any).localStorage = origLocalStorage
    if (origDocument === undefined) delete (global as any).document
    else (global as any).document = origDocument
  })

  it('defaults to "default" when unset or invalid', () => {
    expect(getPersistedAppTheme()).toBe('default')

    mockStorage[APP_THEME_STORAGE_KEY] = 'nonexistent_theme'
    expect(getPersistedAppTheme()).toBe('default')
  })

  it('applies and persists all 4 overhaul themes via data-theme attribute', () => {
    expect(APP_THEMES).toEqual(['default', 'macrofactor', 'cronometer', 'bitebro'])

    for (const theme of APP_THEMES) {
      applyAppTheme(theme)
      expect(mockStorage[APP_THEME_STORAGE_KEY]).toBe(theme)
      expect(mockAttrs['data-theme']).toBe(theme)
      expect(getPersistedAppTheme()).toBe(theme)
    }
  })

  it('falls back safely when persistAppTheme receives an invalid value', () => {
    persistAppTheme('invalid' as any)
    expect(mockStorage[APP_THEME_STORAGE_KEY]).toBe('default')
  })

  it('coexists cleanly with AccentTheme without overwriting vibemacros_theme', () => {
    injectTheme('matrix')
    applyAppTheme('cronometer')

    expect(mockStorage[THEME_STORAGE_KEY]).toBe('matrix')
    expect(getPersistedTheme()).toBe('matrix')
    expect(mockStyleProps['--accent']).toBe('#22C55E')
    expect(mockStorage[APP_THEME_STORAGE_KEY]).toBe('cronometer')
    expect(mockAttrs['data-theme']).toBe('cronometer')
  })
})
