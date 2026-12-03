import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { getSession, signOut } from './api'
import { dashboardPath } from './features/auth/access'
import { Icon } from './Visuals'
import type { Session, UserProfile } from './types'

interface AuthContextValue {
  user: UserProfile | null; pending: boolean; openLogin: (returnTo?: string) => void
  sessionError: boolean
  endSession: () => Promise<void>
  logoutError: string
  acceptSession: (session: Session) => Promise<void>; refresh: () => void
}
const AuthContext = createContext<AuthContextValue>({ user: null, pending: false, sessionError: false, openLogin: () => {},
  endSession: async () => {},
  logoutError: '',
  acceptSession: async () => {}, refresh: () => {} })
export function useAuth() { return useContext(AuthContext) }

function isPrivateQuery(query: { queryKey: readonly unknown[] }) {
  return ['bookings', 'private'].includes(String(query.queryKey[0]))
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['auth', 'common'])
  const client = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [ending, setEnding] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  // Ignore in-flight anonymous /session responses that finish after login/logout.
  const sessionEpoch = useRef(0)
  // Local session from login/logout until /session/ is explicitly revalidated (refresh).
  const trustedSession = useRef(false)
  useEffect(() => { if (location.pathname === '/') setEnding(false) }, [location.pathname, ending])
  const session = useQuery({
    queryKey: ['session'],
    queryFn: async ({ signal }) => {
      const epoch = sessionEpoch.current
      const data = await getSession(signal)
      if (epoch !== sessionEpoch.current) {
        const cached = client.getQueryData<Session>(['session'])
        if (cached !== undefined) return cached
      } else if (trustedSession.current && !data.user) {
        const cached = client.getQueryData<Session>(['session'])
        if (cached?.user) return cached
      }
      trustedSession.current = Boolean(data.user)
      return data
    },
    refetchOnWindowFocus: true,
  })
  const user = session.error ? null : session.data?.user ?? null
  const refresh = useCallback(() => {
    trustedSession.current = false
    void client.invalidateQueries({ queryKey: ['session'] })
  }, [client])
  useEffect(() => {
    if (!session.isPending && !user) {
      void client.cancelQueries({ predicate: isPrivateQuery })
      client.removeQueries({ predicate: isPrivateQuery })
    }
  }, [client, user, session.isPending])

  async function acceptSession(next: Session) {
    sessionEpoch.current += 1
    trustedSession.current = Boolean(next.user)
    client.setQueryData(['session'], next)
    await client.cancelQueries({ predicate: isPrivateQuery })
    client.removeQueries({ predicate: isPrivateQuery })
  }
  async function endSession() {
    setLogoutError(''); setEnding(true)
    try { await acceptSession(await signOut()); navigate('/', { replace: true }) }
    catch (reason) { setLogoutError(reason instanceof Error ? reason.message : t('sessionError')); setEnding(false); throw reason }
  }

  return <AuthContext.Provider value={{ user, pending: session.isPending || ending, sessionError: Boolean(session.error), endSession, logoutError,
    openLogin: returnTo => navigate(`/connexion?next=${encodeURIComponent(returnTo ?? location.pathname + location.search)}`),
    acceptSession, refresh }}>
    {children}
    {session.error && <div className="session-warning" role="alert">{t('sessionError')}
      <button type="button" className="text-button" onClick={() => void session.refetch()}>{t('common:retry')}</button></div>}
  </AuthContext.Provider>
}

export function AccountNavigation({ variant = 'header' }: { variant?: 'header' | 'sidebar' } = {}) {
  const { t } = useTranslation('auth')
  const { user, pending, endSession, logoutError } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function logout() {
    setBusy(true); setError('')
    try { await endSession() }
    catch (reason) { setError(reason instanceof Error ? reason.message : t('sessionError')) }
    finally { setBusy(false) }
  }
  return <nav className={`account-nav account-nav-${variant}`} aria-label={t('account')}>
    {user ? (
      variant === 'sidebar'
        ? <button type="button" className="logout-button" disabled={busy} onClick={() => void logout()}
            aria-label={t('logout')} title={t('logout')}>
            <Icon name="logout" />
            <span>{t('logout')}</span>
          </button>
        : <>
            <Link to={dashboardPath(user)}>{t('workspace:dashboard')}</Link>
            <Link to="/reservations">{t('bookings')}</Link>
            <Link to="/profil">{t('profile')}</Link>
            <button type="button" className="text-button" disabled={busy} onClick={() => void logout()}>{t('logout')}</button>
          </>
    ) : (
      <>
        <Link to="/connexion" className="auth-nav-button auth-nav-login" aria-disabled={pending}>
          <Icon name="lock" />
          <span>{t('login')}</span>
        </Link>
        <Link to="/inscription" className="auth-nav-button auth-nav-register" aria-disabled={pending}>
          <Icon name="userPlus" />
          <span>{t('register')}</span>
        </Link>
      </>
    )}
    {(error || logoutError) && <span role="alert" className="error">{error || logoutError}</span>}
  </nav>
}
