import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { AccountNavigation, useAuth } from '../Auth'
import { LanguagePicker } from '../components/LanguagePicker'
import { dashboardPath, dashboardRole, displayInitials, displayName } from '../features/auth/access'
import NotificationsMenu from '../NotificationsMenu'
import { Icon, type IconName } from '../Visuals'

type NavItem = { to: string; label: string; icon: IconName; end?: boolean }

export default function DashboardLayout() {
  const { t } = useTranslation(['portal', 'workspace', 'auth', 'common', 'landing'])
  const { user } = useAuth()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [location.pathname, location.search])
  if (!user) return <Outlet />
  const role = dashboardRole(user)
  if (role === 'agriculteur') return <Outlet />

  const name = displayName(user)
  const overview: NavItem[] = [
    {
      to: dashboardPath(user),
      label: role === 'admin' ? t('workspace:administration') : t('overview'),
      icon: role === 'admin' ? 'settings' : 'home',
      end: true,
    },
  ]
  const operations: NavItem[] = role === 'admin'
    ? [{ to: '/reservations', label: t('receivedBookings'), icon: 'clock' }]
    : [
        { to: '/planning', label: t('workspace:planning'), icon: 'calendar' },
        { to: '/reservations', label: role === 'proprietaire' ? t('receivedBookings') : t('millBookings'), icon: 'clock' },
        { to: '/operations', label: t('workspace:operations'), icon: 'oil' },
      ]
  const mills: NavItem[] = [
    { to: '/gestion', label: role === 'agent' ? t('assignedMills') : t('workspace:manageMills'), icon: 'mill' },
  ]
  const account: NavItem[] = [
    ...(role === 'proprietaire'
      ? [{ to: '/agents', label: t('workspace:agentsNav'), icon: 'users' as const }]
      : []),
    ...(role === 'admin'
      ? [
          { to: '/utilisateurs', label: t('workspace:users'), icon: 'users' as const, end: true },
          { to: '/utilisateurs/archives', label: t('workspace:usersArchiveNav'), icon: 'archive' as const },
        ]
      : []),
    { to: '/profil', label: t('auth:profile'), icon: 'user' },
  ]
  const groups: { title: string; items: NavItem[] }[] = [
    { title: t('navGroupOverview'), items: overview },
    { title: t('navGroupOperations'), items: operations },
    { title: t('navGroupMills'), items: mills },
    { title: t('navGroupAccount'), items: account },
  ]

  let lastGroup = ''
  return <div className="dashboard-layout" onKeyDown={event => {
    if (event.key === 'Escape' && open) { setOpen(false); toggle.current?.focus() }
  }}>
    <aside className="dashboard-sidebar" id="dashboard-sidebar" data-open={open}>
      <Link to={dashboardPath(user)} className="dashboard-brand" aria-label={t('common:brand')}>
        <img src="/logo-zitounet.png" alt="" width="160" height="54" />
      </Link>
      <div className="sidebar-identity">
        <span className="sidebar-avatar" aria-hidden="true">{displayInitials(user)}</span>
        <div>
          <p className="sidebar-user">{name}</p>
          <p className="sidebar-role-pill">{t(`workspace:roles.${role}`)}</p>
        </div>
      </div>
      <nav className="dashboard-navigation" aria-label={t('workspace:navigation')}>
        {groups.flatMap(group => group.items.map(item => {
          const showGroup = group.title !== lastGroup
          lastGroup = group.title
          const active = item.end
            ? location.pathname === item.to
            : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
          return <div key={`${group.title}-${item.to}`} className="nav-block">
            {showGroup && <p className="nav-group-label">{group.title}</p>}
            <NavLink to={item.to} end={item.end} className={active ? 'active' : undefined}>
              <span className="nav-icon"><Icon name={item.icon} /></span>
              <span>{item.label}</span>
            </NavLink>
          </div>
        }))}
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-ornament" aria-hidden="true"><Icon name="leaf" /></div>
        <AccountNavigation variant="sidebar" />
      </div>
    </aside>
    {open && <button className="sidebar-scrim" aria-label={t('landing:closeMenu')} onClick={() => setOpen(false)} />}
    <div className="dashboard-body">
      <header className="dashboard-header">
        <button type="button" ref={toggle} className="dashboard-toggle" aria-expanded={open}
          aria-controls="dashboard-sidebar" aria-label={t('landing:menu')}
          onClick={() => setOpen(!open)}><Icon name="menu" /></button>
        <NotificationsMenu className="header-notifications-menu" />
        <LanguagePicker />
      </header>
      <div className="dashboard-content" id="main-content" tabIndex={-1}><Outlet /></div>
    </div>
  </div>
}
