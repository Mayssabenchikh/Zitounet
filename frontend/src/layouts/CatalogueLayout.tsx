import { Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../Auth'
import { isStaffUser } from '../features/auth/access'
import DashboardLayout from './DashboardLayout'

/** Catalogue public pour les visiteurs / agriculteurs ; sidebar métier pour le staff. */
export default function CatalogueLayout() {
  const { t } = useTranslation('common')
  const { user, pending } = useAuth()
  if (pending) return <main className="auth-loading"><p role="status">{t('loading')}</p></main>
  if (user && isStaffUser(user)) return <DashboardLayout />
  return <Outlet />
}
