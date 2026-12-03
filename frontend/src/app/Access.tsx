import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../Auth'
import { dashboardPath, dashboardRole } from '../features/auth/access'

export function StatusPage({ code = 404 }: { code?: 403 | 404 }) {
  const { t } = useTranslation(['portal', 'common'])
  const { user } = useAuth()
  return <main className="status-page"><p className="premium-eyebrow">{code}</p><h1>{t(code === 403 ? 'workspace:accessDenied' : 'common:notFound')}</h1>
    <p>{t(code === 403 ? 'forbiddenHelp' : 'notFoundHelp')}</p><div className="button-row"><Link className="primary-button" to={user ? dashboardPath(user) : '/'}>{t(user ? 'workspace:dashboard' : 'backHome')}</Link>
      <Link to="/huileries">{t('common:mapNav')}</Link></div></main>
}
export function RequireAuth({ children, role }: { children: ReactNode; role?: string }) {
  const { t } = useTranslation('common')
  const { user, pending, sessionError, refresh } = useAuth()
  const location = useLocation()
  if (pending) return <main className="account-page"><p role="status">{t('loading')}</p></main>
  if (sessionError) return <main className="account-page"><p role="alert">{t('auth:sessionError')}</p>
    <button type="button" className="primary-button" onClick={refresh}>{t('retry')}</button></main>
  if (!user) return <Navigate replace to={`/connexion?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`} />
  if (user.must_change_password && location.pathname !== '/profil') {
    return <Navigate replace to="/profil" />
  }
  if (role && dashboardRole(user) !== role) return <StatusPage code={403} />
  return children
}
export function DashboardRedirect() {
  const { user } = useAuth()
  return user ? <Navigate replace to={dashboardPath(user)} /> : null
}
