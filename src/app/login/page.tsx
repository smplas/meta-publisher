'use client'

import { signIn } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'

function LoginForm() {
  const searchParams = useSearchParams()
  const callbackUrl = searchParams.get('callbackUrl') || '/admin'
  const error = searchParams.get('error')

  return (
    <div className="min-h-screen bg-offwhite flex flex-col">
      <div className="h-10 border-b border-gray-200 flex items-center px-4">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-gray-400">
          Internal · Funnel
        </span>
      </div>

      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10">
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-gray-500 mb-3">
              Meta Publisher
            </p>
            <h1 className="font-editorial italic text-5xl text-gray-900 leading-[0.95] tracking-tight">
              Sign in.
            </h1>
            <p className="text-sm text-gray-500 mt-4 leading-relaxed">
              Internal admin for ad launching, asset library,
              and AI campaign tools. Restricted to authorised accounts.
            </p>
          </div>

          {error && (
            <div className="mb-5 px-4 py-3 rounded-2xl bg-pink-light text-gray-900 text-sm">
              {error === 'AccessDenied'
                ? 'Access denied. Your account is not authorised for this app.'
                : 'An error occurred. Please try again.'}
            </div>
          )}

          <button
            onClick={() => signIn('google', { callbackUrl })}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-gray-900 text-white rounded-full font-medium text-sm hover:bg-black transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden>
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#fff" opacity=".95" />
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#fff" opacity=".75" />
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#fff" opacity=".55" />
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#fff" opacity=".85" />
            </svg>
            Sign in with Google
          </button>

          <p className="mt-4 text-xs text-gray-400 text-center font-mono uppercase tracking-wider">
            Authorised accounts only
          </p>
        </div>
      </div>

      <div className="px-6 py-4 border-t border-gray-200 flex items-center justify-between text-[11px] text-gray-400">
        <span className="font-mono uppercase tracking-wider">Meta Publisher · Internal</span>
        <a
          href="https://example.com"
          className="font-mono uppercase tracking-wider hover:text-gray-700 transition-colors"
        >
          example.com →
        </a>
      </div>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-offwhite flex items-center justify-center">
          <div className="text-gray-500 text-sm">Loading…</div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  )
}
