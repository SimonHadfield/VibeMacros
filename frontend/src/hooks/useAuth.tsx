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
import { injectTheme, getPersistedTheme } from '@/lib/theme'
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
    if (storedTheme) {
      injectTheme(storedTheme)
    }

    // Check if in Guest / Local Mode first
    if (localStore.isGuestMode()) {
      const guestProf = localStore.getGuestProfile()
      if (guestProf) {
        setUser(guestProf)
        setIsGuest(true)
        injectTheme(storedTheme || guestProf.accent_theme || 'electric_blue')
      }
      setIsLoading(false)
      return
    }

    // Restore session from PocketBase's persisted authStore (localStorage)
    if (pb.authStore.isValid && pb.authStore.model) {
      const profile = pb.authStore.model as unknown as UserProfile
      setUser(profile)
      setIsGuest(false)
      // Prioritize storedTheme if user previously saved a theme preference locally
      injectTheme(storedTheme || profile.accent_theme || 'electric_blue')
    }
    setIsLoading(false)

    const unsubscribe = pb.authStore.onChange((_token, model) => {
      if (model) {
        const profile = model as unknown as UserProfile
        setUser(profile)
        setIsGuest(false)
        if (profile.accent_theme) {
          injectTheme(profile.accent_theme)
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
    setUser(profile)
    injectTheme(profile.accent_theme)
    router.push('/dashboard')
  }

  const loginAsGuest = (): void => {
    localStore.setGuestMode(true)
    const guestProf = localStore.getGuestProfile()
    setUser(guestProf)
    setIsGuest(true)
    if (guestProf?.accent_theme) {
      injectTheme(guestProf.accent_theme)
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
    if (localStore.isGuestMode()) {
      const g = localStore.getGuestProfile()
      setUser(g)
      return
    }
    if (!pb.authStore.model?.id) return
    const updated = await pb.collection('users').getOne(
      pb.authStore.model.id
    ) as unknown as UserProfile
    pb.authStore.save(pb.authStore.token, updated)
    setUser(updated)
    injectTheme(updated.accent_theme)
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
