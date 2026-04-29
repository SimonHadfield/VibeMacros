'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useAuth } from '@/hooks/useAuth'

// ---------------------------------------------------------------------------
// Icons — simple SVG outlines, 20×20 viewBox
// ---------------------------------------------------------------------------

function IconHome() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
      <path d="M9 22V12h6v10" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function IconPhase() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v18h18" />
      <path d="M7 16l4-4 4 4 4-4" />
    </svg>
  )
}

function IconPartner() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <circle cx={9} cy={7} r={4} />
      <path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2" />
      <path d="M16 3.13a4 4 0 010 7.75" />
      <path d="M21 21v-2a4 4 0 00-3-3.85" />
    </svg>
  )
}

function IconSettings() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <circle cx={12} cy={12} r={3} />
      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Tab config
// ---------------------------------------------------------------------------

interface Tab {
  href: string
  label: string
  Icon: () => JSX.Element
  matchPrefix?: string
}

const TABS: Tab[] = [
  { href: '/dashboard', label: 'Home',     Icon: IconHome },
  { href: '/log/meal',  label: 'Log',      Icon: IconPlus,     matchPrefix: '/log' },
  { href: '/phase',     label: 'Phase',    Icon: IconPhase },
  { href: '/partner',   label: 'Partner',  Icon: IconPartner },
  { href: '/settings',  label: 'Settings', Icon: IconSettings },
]

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function BottomNav() {
  const pathname = usePathname()
  const { user, isLoading } = useAuth()

  if (pathname === '/login') return null
  if (!isLoading && !user) return null

  return (
    <nav
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderTop: '1px solid var(--border)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
      className="fixed bottom-0 inset-x-0 z-50"
    >
      <div className="max-w-lg mx-auto flex">
        {TABS.map(({ href, label, Icon, matchPrefix }) => {
          const isActive = matchPrefix
            ? pathname.startsWith(matchPrefix)
            : pathname === href
          return (
            <Link
              key={href}
              href={href}
              style={{ color: isActive ? 'var(--accent)' : 'var(--text-muted)' }}
              className="flex-1 flex flex-col items-center justify-center py-3 gap-1 transition-colors"
            >
              <Icon />
              <span className="text-[10px] font-medium tracking-wide">{label}</span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
