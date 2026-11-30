import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from './Auth'
import { date, number } from './format'
import { filteredBookings, getOperations, getStatistics, getUsers } from './workspaceApi'
import { AccountGate, Pager, QueryState, usePrivateQuery } from './workspace'
import { PredictionStatusPanel } from './PredictionStatus'
import { IndicatorsPanel } from './Indicators'
import { dashboardPath, dashboardRole } from './features/auth/access'
import { Icon, type IconName } from './Visuals'

export function DashboardPage() { return <AccountGate><Dashboard /></AccountGate> }

export function FarmerHomeSections() {
  const { user } = useAuth()
  if (!user || user.role !== 'agriculteur' || user.is_administrator) return null
  return <FarmerHomeOverview user={user} />
}

function FarmerHomeOverview({ user }: { user: NonNullable<ReturnType<typeof useAuth>['user']> }) {
  const { t, i18n } = useTranslation(['farmer', 'workspace'])
  const [now] = useState(() => new Date().toISOString())
  const stats = usePrivateQuery(['statistics'], signal => getStatistics(signal))
  const upcoming = usePrivateQuery(['farmer-upcoming-booking', now], signal =>
    filteredBookings(1, { statut: 'confirmee', debut_apres: now }, signal))
  const operations = usePrivateQuery(['operations', 1], signal => getOperations(1, {}, signal))
  const recentOperations = (operations.data?.results ?? []).filter(operation => operation.origine_donnees !== 'fictive')
  const data = stats.data
  const statuses = [
    ['pending', data?.par_statut.en_attente ?? 0],
    ['confirmed', data?.par_statut.confirmee ?? 0],
    ['cancelled', data?.par_statut.annulee ?? 0],
  ] as const
  const nextBooking = upcoming.data?.results[0]
  return <section className="farmer-home section-shell" aria-label={t('welcomeEyebrow')}>
    <div className="farmer-welcome">
      <div><p className="premium-eyebrow">{t('welcomeEyebrow')}</p>
        <h2>{t('welcomeTitle', { name: user.first_name || user.username })}</h2><p>{t('welcomeBody')}</p></div>
      <Link className="premium-button" to="#explorer">{t('quickFind')}</Link>
    </div>
    <div className="farmer-home-grid">
      {data && data.reservations > 0 && <section className="farmer-summary-card" aria-labelledby="farmer-bookings-heading">
        <div className="farmer-section-heading"><h3 id="farmer-bookings-heading">{t('bookingSummary')}</h3><Link to="/reservations">{t('viewBookings')}</Link></div>
        <dl className="farmer-counts">{statuses.filter(([, count]) => count > 0).map(([key, count]) =>
          <div key={key}><dt>{t(key)}</dt><dd>{number(count, i18n.resolvedLanguage ?? 'fr')}</dd></div>)}</dl>
      </section>}
      {nextBooking && <section className="farmer-summary-card farmer-next-booking" aria-labelledby="farmer-next-heading">
        <h3 id="farmer-next-heading">{t('nextBooking')}</h3><p className="farmer-mill-name">{nextBooking.huilerie_nom}</p>
        <p>{date(nextBooking.debut_prevu, i18n.resolvedLanguage ?? 'fr')}</p>
        <Link to="/reservations">{t('followBooking')}</Link>
      </section>}
      {recentOperations.length > 0 && <section className="farmer-summary-card farmer-operations" aria-labelledby="farmer-operations-heading">
        <div className="farmer-section-heading"><h3 id="farmer-operations-heading">{t('operations')}</h3><Link to="/operations">{t('viewOperations')}</Link></div>
        <ul>{recentOperations.slice(0, 3).map(operation => <li key={operation.id}>
          <div><Link to={`/reservations/${operation.reservation_id}`}>{t('operation', { id: number(operation.reservation_id, i18n.resolvedLanguage ?? 'fr') })}</Link>
            <span className={`farmer-operation-status ${operation.fin_reelle ? 'is-complete' : ''}`}>
              {t(operation.fin_reelle ? 'completed' : 'processing')}</span></div>
          {operation.quantite_reelle_kg != null && <p>{t('actualQuantity', {
            amount: number(Number(operation.quantite_reelle_kg), i18n.resolvedLanguage ?? 'fr') })}</p>}
          {operation.debut_reel && <p>{date(operation.debut_reel, i18n.resolvedLanguage ?? 'fr')}
            {operation.fin_reelle ? ` → ${date(operation.fin_reelle, i18n.resolvedLanguage ?? 'fr')}` : ''}</p>}
        </li>)}</ul>
      </section>}
      <IndicatorsPanel hideWhenEmpty allowDemo={false} heading={t('activity')} />
    </div>
  </section>
}

type Action = readonly [string, string, IconName, string]

function Dashboard() {
  const { t } = useTranslation(['workspace', 'auth', 'portal'])
  const { user } = useAuth()
  const role = dashboardRole(user!)
  const query = usePrivateQuery(['statistics'], signal => getStatistics(signal))
  const actions: Action[] = role === 'agent'
    ? [
        ['/planning', 'planning', 'calendar', 'actionPlanning'],
        ['/reservations', 'auth:bookings', 'clock', 'actionBookings'],
        ['/operations', 'operations', 'oil', 'actionOperations'],
        ['/gestion', 'portal:assignedMills', 'mill', 'actionAssignedMills'],
      ]
    : [
        ['/gestion', 'manageMills', 'mill', 'actionManageMills'],
        ['/reservations', 'auth:bookings', 'clock', 'actionBookings'],
        ['/planning', 'planning', 'calendar', 'actionPlanning'],
        ['/operations', 'operations', 'oil', 'actionOperations'],
      ]
  return <main className="workspace-page role-dashboard">
    <p className="eyebrow">{t(`roles.${role}`)}</p>
    <h1>{t(`portal:dashboardTitles.${role}`)}</h1>
    <p className="dashboard-intro">{t(`portal:dashboardIntros.${role}`)}</p>
    <QueryState query={query}>{query.data && <StatisticsCards stats={query.data} role={role} />}</QueryState>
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
    {(role === 'proprietaire') && <IndicatorsPanel />}
  </main>
}

function StatisticsCards({ stats, role }: { stats: Awaited<ReturnType<typeof getStatistics>>; role: string }) {
  const { t, i18n } = useTranslation(['workspace', 'insights'])
  const rows = (role === 'agent'
    ? [
        ['pendingCount', stats.par_statut.en_attente ?? 0, 'bell'],
        ['confirmedCount', stats.par_statut.confirmee ?? 0, 'check'],
        ['completedCount', stats.operations_terminees, 'oil'],
        ['activeMillCount', stats.huileries_actives_accessibles, 'mill'],
      ]
    : role === 'admin'
      ? [
          ['reservationCount', stats.reservations, 'clock'],
          ['pendingCount', stats.par_statut.en_attente ?? 0, 'bell'],
          ['processedQuantity', Number(stats.quantite_traitee_kg), 'chart'],
          ['activeMillCount', stats.huileries_actives_accessibles, 'mill'],
        ]
      : [
          ['pendingCount', stats.par_statut.en_attente ?? 0, 'bell'],
          ['confirmedCount', stats.par_statut.confirmee ?? 0, 'check'],
          ['completedCount', stats.operations_terminees, 'oil'],
          ['activeMillCount', stats.huileries_actives_accessibles, 'mill'],
        ]) as const
  return <dl className="statistics-grid overview-stats">{rows.map(([label, value, icon]) => <div className="statistic-card" key={label}>
    <dt><Icon name={icon} />{t(label)}</dt>
    <dd>{number(value, i18n.resolvedLanguage ?? 'fr')}</dd>
  </div>)}</dl>
}

export function AdministrationPage() { return <AccountGate admin><Administration /></AccountGate> }
function Administration() {
  const { t } = useTranslation(['workspace', 'portal'])
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const query = usePrivateQuery(['users', page], signal => getUsers(page, signal))
  const stats = usePrivateQuery(['statistics'], signal => getStatistics(signal))
  const actions: Action[] = [
    ['/gestion', 'manageMills', 'mill', 'actionManageMills'],
    ['/reservations', 'superviseBookings', 'clock', 'actionBookings'],
    ['/planning', 'planning', 'calendar', 'actionPlanning'],
    ['/operations', 'operations', 'oil', 'actionOperations'],
  ]
  return <main className="workspace-page role-dashboard">
    <p className="eyebrow">{t('roles.admin')}</p>
    <h1>{t('portal:dashboardTitles.admin')}</h1>
    <p className="dashboard-intro">{t('portal:dashboardIntros.admin')}</p>
    <QueryState query={stats}>{stats.data && <StatisticsCards stats={stats.data} role="admin" />}</QueryState>
    <section className="quick-links" aria-labelledby="admin-actions-heading">
      <h2 id="admin-actions-heading">{t('quickActions')}</h2>
      <div className="action-grid">
        {actions.map(([to, label, icon, hint]) => (
          <Link key={to} to={to} className="action-card">
            <span className="action-icon"><Icon name={icon} /></span>
            <strong>{t(label)}</strong>
            <span>{t(`portal:${hint}`)}</span>
          </Link>
        ))}
      </div>
    </section>
    <IndicatorsPanel />
    <PredictionStatusPanel />
    <section className="admin-users-panel">
      <h2>{t('users')}</h2>
      <p>{t('usersHelp')}</p>
      {user!.can_access_admin && <a href="/admin/accounts/user/" className="text-button">{t('advancedAccounts')}</a>}
      <QueryState query={query}>
        <div className="table-scroll"><table><caption>{t('users')}</caption><thead><tr>
          <th scope="col">{t('userId')}</th><th scope="col">{t('username')}</th><th scope="col">{t('email')}</th>
          <th scope="col">{t('role')}</th><th scope="col">{t('accountLanguage')}</th>
        </tr></thead><tbody>{query.data?.results.map(person => <tr key={person.id}>
          <td><bdi>{person.id}</bdi></td><td>{person.username}</td><td dir="ltr">{person.email}</td>
          <td>{t(`roles.${person.role}`)}</td><td>{({ fr: 'Français', ar: 'العربية', en: 'English' })[person.preferred_language]}</td>
        </tr>)}</tbody></table></div>
        <Pager data={query.data} page={page} setPage={setPage} />
      </QueryState>
    </section>
  </main>
}

export function StatisticsPage() {
  return <AccountGate><StatisticsRedirect /></AccountGate>
}

function StatisticsRedirect() {
  const { user } = useAuth()
  return <Navigate replace to={dashboardPath(user!)} />
}
