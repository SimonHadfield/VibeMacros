'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { pb, localStore } from '@/lib/pocketbase'
import { useAuth } from '@/hooks/useAuth'

export default function SignUpPage() {
  const router = useRouter()
  const { login } = useAuth()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [country, setCountry] = useState('UK')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)

    try {
      // Create user record in PocketBase
      const newUser = await pb.collection('users').create({
        email,
        password,
        passwordConfirm: password,
        display_name: displayName.trim() || 'Athlete',
        country,
        accent_theme: 'electric_blue',
        protein_goal_method: 'g_per_kg',
        protein_goal_value: 2.2,
        ema_span_default: 7,
      })

      // Authenticate directly
      await login(email, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed — please try again')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="flex items-center justify-center px-4 py-8"
    >
      <div
        style={{
          backgroundColor: 'var(--bg-card)',
          border: '1px solid var(--border)',
        }}
        className="w-full max-w-sm rounded-2xl p-8"
      >
        <h1
          style={{ color: 'var(--text-primary)' }}
          className="text-2xl font-bold mb-2 tracking-tight"
        >
          Join VibeMacros
        </h1>
        <p style={{ color: 'var(--text-muted)' }} className="text-sm mb-6">
          Create your athlete profile
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="displayName"
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium uppercase tracking-widest"
            >
              Name
            </label>
            <input
              id="displayName"
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none focus:ring-2"
              placeholder="e.g. Alex"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="email"
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium uppercase tracking-widest"
            >
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none focus:ring-2"
              placeholder="you@example.com"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="password"
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium uppercase tracking-widest"
            >
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none focus:ring-2"
              placeholder="Min 8 characters"
            />
          </div>

          {/* Country Selection for OFF */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="country"
              style={{ color: 'var(--text-muted)' }}
              className="text-xs font-medium uppercase tracking-widest"
            >
              Country (Food Database Localization)
            </label>
            <select
              id="country"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-3 py-3 text-sm outline-none cursor-pointer"
            >
              <option value="UK">United Kingdom (UK)</option>
              <option value="US">United States (US)</option>
              <option value="CA">Canada (CA)</option>
              <option value="AU">Australia (AU)</option>
              <option value="DE">Germany (DE)</option>
              <option value="FR">France (FR)</option>
              <option value="ES">Spain (ES)</option>
              <option value="IT">Italy (IT)</option>
            </select>
          </div>

          {error && (
            <p
              style={{ color: 'var(--text-muted)', backgroundColor: 'var(--bg-secondary)' }}
              className="text-sm rounded-lg px-4 py-3"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            style={{
              backgroundColor: 'var(--accent)',
              opacity: isSubmitting ? 0.6 : 1,
            }}
            className="rounded-lg px-4 py-3 text-sm font-semibold text-white transition-opacity mt-2"
          >
            {isSubmitting ? 'Creating account…' : 'Sign Up'}
          </button>
        </form>

        <p style={{ color: 'var(--text-muted)' }} className="text-xs text-center mt-6">
          Already have an account?{' '}
          <Link href="/login" style={{ color: 'var(--accent)' }} className="font-semibold underline">
            Sign In
          </Link>
        </p>
      </div>
    </main>
  )
}
