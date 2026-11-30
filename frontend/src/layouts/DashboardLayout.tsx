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

  const owner = role === 'proprietaire' || role === 'admin'
  const name = displayName(user)

  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: t('navGroupOverview'),
      items: [
        { to: dashboardPath(user), label: t('overview'), icon: 'home', end: true },
        { to: '/huileries', label: t('workspace:findMill'), icon: 'pin' },
      ],
    },
    {
      title: t('navGroupOperations'),
      items: [
        { to: '/planning', label: t('workspace:planning'), icon: 'calendar' },
        { to: '/reservations', label: owner ? t('receivedBookings') : t('auth:bookings'), icon: 'clock' },
        { to: '/operations', label: t('workspace:operations'), icon: 'oil' },
      ],
    },
    {
      title: t('navGroupMills'),
      items: [
        { to: '/gestion', label: owner ? t('workspace:manageMills') : t('assignedMills'), icon: 'mill' },
      ],
    },
    {
      title: t('navGroupAccount'),
      items: [{ to: '/profil', label: t('auth:profile'), icon: 'users' }],
    },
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
      <div className="sidebar-account">
        <AccountNavigation variant="sidebar" />
      </div>
    </aside>
    {open && <button className="sidebar-scrim" aria-label={t('landing:closeMenu')} onClick={() => setOpen(false)} />}
    <div className="dashboard-body">
      <header className="dashboard-header">
        <button type="button" ref={toggle} className="dashboard-toggle" aria-expanded={open}
          aria-controls="dashboard-sidebar" aria-label={t('landing:menu')}
          onClick={() => setOpen(!open)}><Icon name="menu" /></button>
        <div className="dashboard-header-copy">
          <span className="dashboard-breadcrumb">{t(`workspace:roles.${role}`)}</span>
          <p>{t('yourSpace')}</p>
        </div>
        <NotificationsMenu className="header-notifications-menu" />
        <LanguagePicker />
      </header>
      <div className="dashboard-content" id="main-content" tabIndex={-1}><Outlet /></div>
    </div>
  </div>
}
