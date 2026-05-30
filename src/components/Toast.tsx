'use client'

import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'

type ToastVariant = 'success' | 'error' | 'info'
type Toast = { id: number; message: string; variant: ToastVariant }

type ToastContextType = {
  toast: (message: string, variant?: ToastVariant) => void
}

const ToastContext = createContext<ToastContextType>({ toast: () => {} })

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = Date.now() + Math.random()
    setToasts((prev) => [...prev, { id, message, variant }])
    if (variant !== 'error') {
      setTimeout(() => dismiss(id), 4000)
    }
  }, [dismiss])

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 max-w-md">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2 rounded-2xl text-sm shadow-lg flex items-start gap-3 ${
              t.variant === 'error'
                ? 'bg-pink text-gray-900'
                : t.variant === 'success'
                ? 'bg-lime text-gray-900'
                : 'bg-gray-900 text-white'
            }`}
          >
            <span className="flex-1 whitespace-pre-wrap break-words">{t.message}</span>
            {t.variant === 'error' && (
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss"
                className="shrink-0 -mr-1 text-gray-900/70 hover:text-gray-900 text-base leading-none"
              >
                ×
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  return useContext(ToastContext)
}
