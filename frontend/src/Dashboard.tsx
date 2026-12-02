import { useTranslation } from 'react-i18next'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from './Auth'
import { getStatistics } from './workspaceApi'
import { AccountGate, QueryState, usePrivateQuery } from './workspace'
import { dashboardPath, dashboardRole } from './features/auth/access'
import { Icon, type IconName } from './Visuals'
import { RoleDashboard } from './dashboard/RoleDashboard'

export function DashboardPage() { return <AccountGate><Dashboard /></AccountGate> }

type Action = readonly [string, string, IconName, string]

function Dashboard() {
  const { t } = useTranslation(['workspace', 'auth', 'portal'])
  const { user } = useAuth()
  const role = dashboardRole(user!)
  const query = usePrivateQuery(['statistics'], signal => getStatistics(signal))
  const actions: Action[] = role === 'agent'
    ? [
        ['/planning', 'planning', 'calendar', 'actionPlanning'],
        ['/reservations', 'portal:millBookings', 'clock', 'actionBookings'],
        ['/operations', 'operations', 'oil', 'actionOperations'],
        ['/gestion', 'portal:assignedMills', 'mill', 'actionAssignedMills'],
      ]
    : [
        ['/gestion', 'manageMills', 'mill', 'actionManageMills'],
        ['/reservations', 'portal:receivedBookings', 'clock', 'actionBookings'],
        ['/planning', 'planning', 'calendar', 'actionPlanning'],
        ['/operations', 'operations', 'oil', 'actionOperations'],
        ['/agents', 'agentsNav', 'users', 'actionAgents'],
      ]
  return <main className="workspace-page role-dashboard">
    <p className="eyebrow">{t(`roles.${role}`)}</p>
    <h1>{t(`portal:dashboardTitles.${role}`)}</h1>
    <p className="dashboard-intro">{t(`portal:dashboardIntros.${role}`)}</p>
    <QueryState query={query}>{query.data && (
      <RoleDashboard role={role} stats={query.data}>
        <section className="quick-links" aria-labelledby="quick-actions-heading">
          <h2 id="quick-actions-heading">{t('quickActions')}</h2>
          <div className="action-grid">
            {actions.map(([to, label, icon, hint]) => (
              <Link key={to + String(label)} to={to} className="action-card">
                <span className="action-icon"><Icon name={icon} /></span>
                <strong>{t(label)}</strong>
                <span>{t(`portal:${hint}`)}</span>
              </Link>
            ))}
          </div>
        </section>
      </RoleDashboard>
    )}</QueryState>
  </main>
}

export function AdministrationPage() { return <AccountGate admin><Administration /></AccountGate> }
function Administration() {
  const { t } = useTranslation(['workspace', 'portal'])
  const stats = usePrivateQuery(['statistics'], signal => getStatistics(signal))
  return <main className="workspace-page role-dashboard">
    <p className="eyebrow">{t('roles.admin')}</p>
    <h1>{t('portal:dashboardTitles.admin')}</h1>
    <p className="dashboard-intro">{t('portal:dashboardIntros.admin')}</p>
    <QueryState query={stats}>{stats.data && (
      <RoleDashboard role="admin" stats={stats.data}>
        <section className="quick-links" aria-labelledby="quick-actions-heading">
          <h2 id="quick-actions-heading">{t('quickActions')}</h2>
          <div className="action-grid">
            <Link to="/utilisateurs" className="action-card">
              <span className="action-icon"><Icon name="users" /></span>
              <strong>{t('users')}</strong>
              <span>{t('portal:actionAdmin')}</span>
            </Link>
            <Link to="/utilisateurs/archives" className="action-card">
              <span className="action-icon"><Icon name="archive" /></span>
              <strong>{t('usersArchiveNav')}</strong>
              <span>{t('portal:actionAdmin')}</span>
            </Link>
            <Link to="/reservations" className="action-card">
              <span className="action-icon"><Icon name="clock" /></span>
              <strong>{t('superviseBookings')}</strong>
              <span>{t('portal:actionBookings')}</span>
            </Link>
            <Link to="/gestion" className="action-card">
              <span className="action-icon"><Icon name="mill" /></span>
              <strong>{t('manageMills')}</strong>
              <span>{t('portal:actionManageMills')}</span>
            </Link>
          </div>
        </section>
      </RoleDashboard>
    )}</QueryState>
  </main>
}

export function StatisticsPage() {
  return <AccountGate><StatisticsRedirect /></AccountGate>
}

function StatisticsRedirect() {
  const { user } = useAuth()
  return <Navigate replace to={dashboardPath(user!)} />
}
