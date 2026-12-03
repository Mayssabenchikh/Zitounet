import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { createPortal } from 'react-dom'
import { Icon } from './Visuals'

export type ToastTone = 'success' | 'error' | 'info'

export interface ToastItem {
  id: number
  tone: ToastTone
  message: string
}

interface ToastApi {
  push: (tone: ToastTone, message: string) => void
  success: (message: string) => void
  error: (message: string) => void
  info: (message: string) => void
}

const ToastContext = createContext<ToastApi | null>(null)
const TOAST_MS = 4200

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const timers = useRef(new Map<number, number>())
  const seq = useRef(0)

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer) window.clearTimeout(timer)
    timers.current.delete(id)
    setItems(current => current.filter(item => item.id !== id))
  }, [])

  const push = useCallback((tone: ToastTone, message: string) => {
    const text = message.trim()
    if (!text) return
    const id = ++seq.current
    setItems(current => [...current.slice(-3), { id, tone, message: text }])
    timers.current.set(id, window.setTimeout(() => dismiss(id), TOAST_MS))
  }, [dismiss])

  const api = useMemo<ToastApi>(() => ({
    push,
    success: message => push('success', message),
    error: message => push('error', message),
    info: message => push('info', message),
  }), [push])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastHost items={items} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

export function useToast() {
  const api = useContext(ToastContext)
  if (!api) throw new Error('useToast must be used within ToastProvider')
  return api
}

function ToastHost({ items, onDismiss }: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  const { t } = useTranslation('common')
  if (typeof document === 'undefined' || items.length === 0) return null
  return createPortal(
    <div className="toast-stack" aria-live="polite" aria-relevant="additions text">
      {items.map(item => (
        <div key={item.id} className={`toast toast-${item.tone}`} role={item.tone === 'error' ? 'alert' : 'status'}>
          <span className="toast-icon" aria-hidden="true">
            <Icon name={item.tone === 'error' ? 'alert' : item.tone === 'success' ? 'check' : 'info'} />
          </span>
          <p className="toast-message">{item.message}</p>
          <button type="button" className="toast-close" aria-label={t('dismissToast')} onClick={() => onDismiss(item.id)}>
            <Icon name="close" />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}
