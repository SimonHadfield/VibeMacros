'use client'

import { useState, type FormEvent } from 'react'
import { useAuth } from '@/hooks/useAuth'

export default function LoginPage() {
  const { login, loginAsGuest } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)
    try {
      await login(email, password)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Login failed — check your credentials'
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main
      style={{ backgroundColor: 'var(--bg-primary)', minHeight: '100vh' }}
      className="flex items-center justify-center px-4"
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
          VibeMacros
        </h1>
        <p style={{ color: 'var(--text-muted)' }} className="text-sm mb-8">
          Sign in to your account
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
              }}
              className="rounded-lg px-4 py-3 text-sm outline-none focus:ring-2"
              placeholder="••••••••"
            />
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
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="relative my-6 text-center">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t" style={{ borderColor: 'var(--border)' }}></div>
          </div>
          <span
            style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
            className="relative px-3 text-xs uppercase tracking-wider"
          >
            or
          </span>
        </div>

        <button
          type="button"
          onClick={() => loginAsGuest()}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderColor: 'var(--border)',
            color: 'var(--text-primary)',
          }}
          className="w-full border rounded-lg px-4 py-3 text-sm font-medium hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
        >
          <span>📱</span>
          <span>Continue in Offline / Guest Mode</span>
        </button>

        <p style={{ color: 'var(--text-muted)' }} className="text-xs text-center mt-4 leading-relaxed">
          Guest mode works entirely offline on-device. <br />
          <span className="text-[11px] text-amber-500/80">⚠️ Local data will clear if browser/app storage is reset.</span>
        </p>

        <p style={{ color: 'var(--text-muted)' }} className="text-xs text-center mt-6">
          Don&apos;t have an account?{' '}
          <a href="/signup" style={{ color: 'var(--accent)' }} className="font-semibold underline">
            Sign Up
          </a>
        </p>
      </div>
    </main>
  )
}

