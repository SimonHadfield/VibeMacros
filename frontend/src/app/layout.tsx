import type { Metadata, Viewport } from 'next'
import Script from 'next/script'
import { AuthProvider } from '@/hooks/useAuth'
import { BottomNav } from '@/components/bottom-nav'
import './globals.css'

export const metadata: Metadata = {
  title: 'VibeMacros',
  description: 'Privacy-first nutrition and body composition tracker',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'VibeMacros',
  },
}

export const viewport: Viewport = {
  themeColor: '#0A0A0A',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var themes = {
                    electric_blue: '#3B82F6',
                    soft_violet:   '#A78BFA',
                    coral:         '#F97316',
                    infrared:      '#EF4444',
                    matrix:        '#22C55E',
                    coral_burn:    '#FB923C',
                    arctic:        '#67E8F9',
                    gunmetal:      '#9CA3AF'
                  };
                  var saved = localStorage.getItem('vibemacros_theme');
                  if (!saved) {
                    var rawPb = localStorage.getItem('pocketbase_auth');
                    if (rawPb) {
                      var parsed = JSON.parse(rawPb);
                      if (parsed && parsed.model && parsed.model.accent_theme) {
                        saved = parsed.model.accent_theme;
                      }
                    }
                  }
                  if (saved && themes[saved]) {
                    document.documentElement.style.setProperty('--accent', themes[saved]);
                  }
                  var appThemes = ['default', 'macrofactor', 'cronometer', 'bitebro'];
                  var savedAppTheme = localStorage.getItem('vibemacros_app_theme');
                  var validAppTheme = (savedAppTheme && appThemes.indexOf(savedAppTheme) !== -1) ? savedAppTheme : 'default';
                  document.documentElement.setAttribute('data-theme', validAppTheme);
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body
        style={{
          backgroundColor: 'var(--bg-primary)',
          color: 'var(--text-primary)',
          minHeight: '100vh',
          margin: 0,
        }}
      >
        <AuthProvider>
          {children}
          <BottomNav />
        </AuthProvider>
        <Script id="sw-register" strategy="afterInteractive">
          {`
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', function() {
                navigator.serviceWorker.register('/sw.js')
                  .catch(function(err) { console.warn('SW registration failed:', err); });
              });
            }
          `}
        </Script>
      </body>
    </html>
  )
}
