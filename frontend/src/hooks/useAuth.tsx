'use client'

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { useRouter } from 'next/navigation'
import { pb, localStore } from '@/lib/pocketbase'
import { injectTheme, getPersistedTheme, getPersistedCountry, getPersistedAppTheme, applyAppTheme } from '@/lib/theme'
import type { UserProfile } from '@/lib/pocketbase'

interface AuthState {
  user: UserProfile | null
  isLoading: boolean
  isGuest: boolean
  login: (email: string, password: string) => Promise<void>
  loginAsGuest: () => void
  logout: () => void
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isGuest, setIsGuest] = useState(false)
  const router = useRouter()

  useEffect(() => {
    // Check local storage for directly persisted theme immediately to eliminate hydration flash
    // and give localStorage preference over stale or unpopulated authStore model fields
    const storedTheme = getPersistedTheme()
    const storedCountry = getPersistedCountry()
    applyAppTheme(getPersistedAppTheme())
    if (storedTheme) {
      injectTheme(storedTheme)
    }

    // Check if in Guest / Local Mode first
    if (localStore.isGuestMode()) {
      const guestProf = localStore.getGuestProfile()
      if (guestProf) {
        const mergedGuest: UserProfile = {
          ...guestProf,
          accent_theme: storedTheme || guestProf.accent_theme || 'electric_blue',
          country: storedCountry || guestProf.country || 'UK',
        }
        setUser(mergedGuest)
        setIsGuest(true)
        injectTheme(mergedGuest.accent_theme || 'electric_blue')
      }
      setIsLoading(false)
      return
    }

    // Restore session from PocketBase's persisted authStore (localStorage)
    if (pb.authStore.isValid && pb.authStore.model) {
      const profile = pb.authStore.model as unknown as UserProfile
      const mergedUser: UserProfile = {
        ...profile,
        accent_theme: storedTheme || profile.accent_theme || 'electric_blue',
        country: storedCountry || profile.country || 'UK',
      }
      setUser(mergedUser)
      setIsGuest(false)
      // Prioritize storedTheme if user previously saved a theme preference locally
      injectTheme(mergedUser.accent_theme || 'electric_blue')
    }
    setIsLoading(false)

    const unsubscribe = pb.authStore.onChange((_token, model) => {
      if (model) {
        const profile = model as unknown as UserProfile
        const currentStoredTheme = getPersistedTheme()
        const currentStoredCountry = getPersistedCountry()
        const merged: UserProfile = {
          ...profile,
          accent_theme: currentStoredTheme || profile.accent_theme || 'electric_blue',
          country: currentStoredCountry || profile.country || 'UK',
        }
        setUser(merged)
        setIsGuest(false)
        if (merged.accent_theme) {
          injectTheme(merged.accent_theme)
        }
      } else if (!localStore.isGuestMode()) {
        setUser(null)
        setIsGuest(false)
      }
    })

    return () => {
      unsubscribe()
    }
  }, [])

  const login = async (email: string, password: string): Promise<void> => {
    localStore.setGuestMode(false)
    setIsGuest(false)
    const authData = await pb.collection('users').authWithPassword(email, password)
    const profile = authData.record as unknown as UserProfile
    const storedTheme = getPersistedTheme()
    const storedCountry = getPersistedCountry()
    const mergedUser: UserProfile = {
      ...profile,
      accent_theme: storedTheme || profile.accent_theme || 'electric_blue',
      country: storedCountry || profile.country || 'UK',
    }
    setUser(mergedUser)
    injectTheme(mergedUser.accent_theme)
    router.push('/dashboard')
  }

  const loginAsGuest = (): void => {
    localStore.setGuestMode(true)
    const guestProf = localStore.getGuestProfile()
    const storedTheme = getPersistedTheme()
    const storedCountry = getPersistedCountry()
    const mergedGuest: UserProfile = {
      ...(guestProf || localStore.saveGuestProfile({})),
      accent_theme: storedTheme || guestProf?.accent_theme || 'electric_blue',
      country: storedCountry || guestProf?.country || 'UK',
    }
    setUser(mergedGuest)
    setIsGuest(true)
    if (mergedGuest.accent_theme) {
      injectTheme(mergedGuest.accent_theme)
    }
    router.push('/dashboard')
  }

  const logout = (): void => {
    localStore.setGuestMode(false)
    pb.authStore.clear()
    setUser(null)
    setIsGuest(false)
    router.push('/login')
  }

  const refreshUser = async (): Promise<void> => {
    const storedTheme = getPersistedTheme()
    const storedCountry = getPersistedCountry()

    if (localStore.isGuestMode()) {
      const g = localStore.getGuestProfile()
      if (g) {
        const merged: UserProfile = {
          ...g,
          accent_theme: storedTheme || g.accent_theme || 'electric_blue',
          country: storedCountry || g.country || 'UK',
        }
        setUser(merged)
      }
      return
    }
    if (!pb.authStore.model?.id) return
    const updated = await pb.collection('users').getOne(
      pb.authStore.model.id
    ) as unknown as UserProfile
    pb.authStore.save(pb.authStore.token, updated)
    const merged: UserProfile = {
      ...updated,
      accent_theme: storedTheme || updated.accent_theme || 'electric_blue',
      country: storedCountry || updated.country || 'UK',
    }
    setUser(merged)
    injectTheme(merged.accent_theme)
  }

  return (
    <AuthContext.Provider value={{ user, isLoading, isGuest, login, loginAsGuest, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
