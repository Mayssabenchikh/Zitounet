import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from './Auth'
import { displayInitials, displayName } from './features/auth/access'
import NotificationsMenu from './NotificationsMenu'
import { Icon } from './Visuals'

export default function FarmerHeader() {
  const { t, i18n } = useTranslation(['farmer', 'landing', 'auth', 'workspace', 'common', 'portal'])
  const { user, endSession } = useAuth()
  const location = useLocation()
  const [navOpen, setNavOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [logoutError, setLogoutError] = useState('')
  const userRoot = useRef<HTMLDivElement>(null)
  const userButton = useRef<HTMLButtonElement>(null)
  const fullName = user ? displayName(user) : ''
  const initials = user ? displayInitials(user) : ''

  useEffect(() => {
    setNavOpen(false); setUserOpen(false)
  }, [location.pathname, location.search, location.hash])

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (!userRoot.current?.contains(event.target as Node)) setUserOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (userOpen) { setUserOpen(false); userButton.current?.focus() }
      else if (navOpen) { setNavOpen(false); document.querySelector<HTMLButtonElement>('.farmer-nav-toggle')?.focus() }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [userOpen, navOpen])

  async function logout() {
    setLogoutError('')
    try { await endSession() }
    catch (error) { setLogoutError(error instanceof Error ? error.message : t('common:sessionError')) }
  }

  if (!user || user.role !== 'agriculteur' || user.is_administrator) return null
  const language = i18n.resolvedLanguage ?? 'fr'

  return <header className="app-header premium-header farmer-header">
    <div className="header-inner">
      <Link to="/" className="brand" aria-label={t('common:brand')}>
        <img src="/logo-zitounet.png" width="180" height="60" alt={t('common:brand')} />
      </Link>
      <button className="menu-toggle farmer-nav-toggle" type="button" aria-expanded={navOpen}
        aria-controls="farmer-site-controls" aria-label={t(navOpen ? 'landing:closeMenu' : 'landing:menu')}
        onClick={() => setNavOpen(value => !value)}><Icon name={navOpen ? 'close' : 'menu'} /></button>
      <div className="site-controls" id="farmer-site-controls" data-open={navOpen}>
        <nav className="primary-navigation farmer-primary-nav" aria-label={t('landing:navigation')}>
          <Link to="/" aria-current={location.pathname === '/' ? 'page' : undefined}>{t('portal:overview')}</Link>
          <Link to="/huileries" aria-current={location.pathname.startsWith('/huileries') ? 'page' : undefined}>{t('landing:findMill')}</Link>
          <Link to="/reservations" aria-current={location.pathname.startsWith('/reservations') ? 'page' : undefined}>{t('auth:bookings')}</Link>
          <Link to="/operations" aria-current={location.pathname.startsWith('/operations') ? 'page' : undefined}>{t('workspace:operations')}</Link>
        </nav>
        <div className="farmer-header-actions">
          <NotificationsMenu />
          <label className="farmer-language-picker"><span className="sr-only">{t('language')}</span>
            <select aria-label={t('language')} value={language} onChange={event => void i18n.changeLanguage(event.target.value)}>
              <option value="fr" lang="fr">🇫🇷 FR</option><option value="ar" lang="ar">🇹🇳 AR</option>
              <option value="en" lang="en">🇬🇧 EN</option>
            </select>
          </label>
          <div className="farmer-dropdown" ref={userRoot}>
            <button ref={userButton} type="button" className="farmer-user-button"
              aria-label={t('userMenu', { name: fullName })} aria-expanded={userOpen}
              aria-controls="farmer-user-menu" onClick={() => setUserOpen(value => !value)}>
              <span className="farmer-avatar" aria-hidden="true">{initials || '•'}</span>
              <span className="farmer-user-name">{fullName}</span><span aria-hidden="true" className="farmer-chevron">⌄</span>
            </button>
            {userOpen && <div id="farmer-user-menu" className="farmer-dropdown-panel farmer-user-panel" role="group" aria-label={t('userMenu', { name: fullName })}>
              <Link to="/profil">{t('auth:profile')}</Link>
              <button type="button" onClick={() => void logout()}>{t('auth:logout')}</button>
              {logoutError && <p role="alert" className="error">{logoutError}</p>}
            </div>}
          </div>
        </div>
      </div>
    </div>
  </header>
}
