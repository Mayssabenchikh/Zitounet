import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryFunctionContext } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router-dom'
import { ApiError } from './api'
import { StatusPage } from './app/Access'
import { useAuth } from './Auth'
import { canManageAgents, isFarmer } from './features/auth/access'
import { number, tunisInputToISO } from './format'
import { useToast } from './Toast'
import type { Page } from './types'

export function usePrivateQuery<T>(key: unknown[], fetcher: (signal: AbortSignal) => Promise<T>, enabled = true) {
  const { user, refresh } = useAuth()
  const { i18n } = useTranslation()
  const queryKey = ['private', user?.id, ...key, i18n.resolvedLanguage]
  const query = useQuery({ queryKey, enabled: !!user && enabled,
    // Conserver un formulaire ouvert pendant la traduction, jamais entre comptes ou ressources.
    placeholderData: (previous, previousQuery) => JSON.stringify(previousQuery?.queryKey.slice(0, -1))
      === JSON.stringify(queryKey.slice(0, -1)) ? previous : undefined,
    queryFn: ({ signal }: QueryFunctionContext) => fetcher(signal) })
  useEffect(() => { if (query.error instanceof ApiError && [401, 403].includes(query.error.status)) refresh() }, [query.error, refresh])
  return query
}

export type WorkspaceToastOption<T> = boolean | string | ((data: T) => string)

export function useWorkspaceMutation<T, V>(
  save: (values: V) => Promise<T>,
  onSaved?: (data: T) => void,
  options?: { successToast?: WorkspaceToastOption<T>; errorToast?: boolean },
) {
  const client = useQueryClient()
  const { refresh } = useAuth()
  const toast = useToast()
  const { t } = useTranslation(['workspace', 'common'])
  const successToast = options?.successToast ?? true
  const errorToast = options?.errorToast ?? true
  return useMutation({ retry: false, mutationFn: save,
    onSuccess: data => {
      onSaved?.(data)
      const message = typeof successToast === 'function' ? successToast(data)
        : successToast === true ? t('workspace:saved')
          : successToast === false ? ''
            : successToast
      if (message) toast.success(message)
      for (const key of ['private', 'bookings', 'mills', 'availability', 'recommendations', 'slots']) {
        void client.invalidateQueries({ queryKey: [key] })
      }
    },
    onError: error => {
      if (errorToast) {
        toast.error(error instanceof Error && error.message ? error.message : t('common:actionFailed'))
      }
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        refresh(); void client.invalidateQueries({ queryKey: ['private'] })
      }
    },
  })
}

export function AccountGate({ children, admin = false, staff = false, owner = false }: {
  children: ReactNode; admin?: boolean; staff?: boolean; owner?: boolean
}) {
  const { t } = useTranslation(['workspace', 'auth', 'common'])
  const { user, pending } = useAuth()
  const location = useLocation()
  if (pending) return <main className="account-page"><p role="status">{t('common:loading')}</p></main>
  if (!user) return <Navigate replace to={`/connexion?next=${encodeURIComponent(location.pathname + location.search)}`} />
  if (admin && !user.is_administrator && user.role !== 'admin') return <StatusPage code={403} />
  if (staff && isFarmer(user)) return <StatusPage code={403} />
  if (owner && !canManageAgents(user)) return <StatusPage code={403} />
  return children
}

export function QueryState({ query, children }: { query: { isPending: boolean; error: Error | null; refetch: () => unknown }; children: ReactNode }) {
  const { t } = useTranslation('common')
  if (query.error) return <div role="alert" className="error empty-state"><p>{query.error.message}</p>
    <button type="button" className="text-button" onClick={() => void query.refetch()}>{t('retry')}</button></div>
  if (query.isPending) return (
    <div role="status" className="skeleton-stack" aria-busy="true" aria-label={t('loading')}>
      <div className="skeleton skeleton-line wide" />
      <div className="skeleton skeleton-card-row">
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
        <div className="skeleton skeleton-card" />
      </div>
      <div className="skeleton skeleton-block" />
    </div>
  )
  return children
}

export function Pager<T>({ data, page, setPage, busy = false, always = false }: {
  data?: Page<T>; page: number; setPage: (page: number) => void; busy?: boolean; always?: boolean
}) {
  const { t, i18n } = useTranslation('common')
  if (!data || (!always && !data.previous && !data.next)) return null
  return <nav className="pagination" aria-label={t('page', { page: number(page, i18n.resolvedLanguage ?? 'fr') })}>
    <button type="button" disabled={busy || !data.previous} onClick={() => setPage(page - 1)}>{t('previous')}</button>
    <span>{t('page', { page: number(page, i18n.resolvedLanguage ?? 'fr') })}</span>
    <button type="button" disabled={busy || !data.next} onClick={() => setPage(page + 1)}>{t('next')}</button>
  </nav>
}

export interface FormField {
  name: string; label: string; type?: 'text' | 'password' | 'integer' | 'float' | 'decimal' | 'datetime' | 'checkbox' | 'select' | 'textarea'
  required?: boolean; value?: string | number | boolean; min?: number; max?: number; maxLength?: number
  choices?: { value: string; label: string }[]; hint?: string; asInteger?: boolean
  decimalPlaces?: number; allowZero?: boolean
}
export function ResourceForm({ title, fields, save, onSaved, note, successToast = true }: { title: string; fields: FormField[];
  save: (body: Record<string, unknown>) => Promise<unknown>; onSaved?: () => void; note?: string
  successToast?: WorkspaceToastOption<unknown> }) {
  const { t } = useTranslation(['workspace', 'common'])
  const id = useId()
  const [values, setValues] = useState<Record<string, string | boolean>>(() => Object.fromEntries(fields.map(field =>
    [field.name, field.type === 'checkbox' ? Boolean(field.value) : String(field.value ?? '')])))
  const [invalid, setInvalid] = useState(false)
  const mutation = useWorkspaceMutation(save, onSaved, { successToast, errorToast: false })
  function submit(event: FormEvent) {
    event.preventDefault(); setInvalid(false)
    try {
      const body: Record<string, unknown> = {}
      for (const field of fields) {
        const raw = values[field.name]
        if (raw === '' && !field.required && ['integer', 'float', 'decimal', 'datetime'].includes(field.type ?? '')) continue
        if (field.type === 'datetime') body[field.name] = tunisInputToISO(String(raw))
        else if (field.type === 'integer' || field.type === 'float' || (field.type === 'select' && field.asInteger)) {
          const value = Number(raw)
          const integer = field.type === 'integer' || field.asInteger
          if (!(integer ? Number.isSafeInteger(value) : Number.isFinite(value))
            || (field.min != null && value < field.min) || (field.max != null && value > field.max)) throw new Error()
          body[field.name] = value
        } else if (field.type === 'decimal') {
          const places = field.decimalPlaces ?? 2
          const pattern = new RegExp(`^\\d+(\\.\\d{1,${places}})?$`)
          const value = Number(raw)
          const tooSmall = field.allowZero ? value < 0 : value <= 0
          if (!pattern.test(String(raw)) || !Number.isFinite(value) || tooSmall || value > 99999999.99) throw new Error()
          body[field.name] = raw
        } else body[field.name] = raw
      }
      mutation.mutate(body)
    } catch { setInvalid(true) }
  }
  return <form className="resource-form" onSubmit={submit} aria-label={title}>
    <h3>{title}</h3>{note && <p className="field-hint">{note}</p>}
    <fieldset disabled={mutation.isPending}>
      {fields.map(field => <div key={field.name} className={field.type === 'checkbox' ? 'checkbox-field' : ''}>
        <label htmlFor={`${id}-${field.name}`}>{field.label}</label>
        {field.type === 'select' ? <select id={`${id}-${field.name}`} value={String(values[field.name])} required={field.required}
          onChange={event => setValues({ ...values, [field.name]: event.target.value })}>
          {field.choices?.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </select> : field.type === 'textarea' ? <textarea id={`${id}-${field.name}`} value={String(values[field.name])}
          required={field.required} maxLength={field.maxLength} onChange={event => setValues({ ...values, [field.name]: event.target.value })} />
          : <input id={`${id}-${field.name}`} type={field.type === 'checkbox' ? 'checkbox' : field.type === 'datetime' ? 'datetime-local'
            : field.type === 'password' ? 'password'
            : ['integer', 'float', 'decimal'].includes(field.type ?? '') ? 'number' : 'text'}
            {...(field.type === 'checkbox' ? { checked: Boolean(values[field.name]) } : { value: String(values[field.name]) })}
            required={field.required}
            min={field.type === 'decimal' ? (field.allowZero ? 0 : .01) : field.min}
            max={field.type === 'decimal' ? 99999999.99 : field.max}
            step={['datetime', 'float'].includes(field.type ?? '') ? 'any'
              : field.type === 'decimal' ? (field.decimalPlaces === 3 ? '.001' : '.01') : '1'}
            maxLength={field.maxLength}
            autoComplete={field.type === 'password' ? 'new-password' : undefined}
            dir={['datetime', 'integer', 'float', 'decimal'].includes(field.type ?? '') ? 'ltr' : undefined}
            onChange={event => setValues({ ...values, [field.name]: field.type === 'checkbox' ? event.target.checked : event.target.value })} />}
        {field.hint && <p className="field-hint">{field.hint}</p>}
      </div>)}
      <button className="primary-button">{mutation.isPending ? t('common:loading') : t('save')}</button>
    </fieldset>
    {invalid && <p role="alert" className="error">{t('invalidForm')}</p>}
    {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
  </form>
}

export function ActionButton({ children, action, className = 'text-button' }: {
  children: ReactNode; action: () => Promise<unknown>; className?: string
}) {
  const mutation = useWorkspaceMutation(action)
  return <span className="inline-action"><button type="button" className={className} disabled={mutation.isPending}
    aria-busy={mutation.isPending}
    onClick={() => mutation.mutate(undefined)}>{children}</button>
    {mutation.error && <span role="alert" className="error">{mutation.error.message}</span>}</span>
}
