import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AccountNavigation, AuthProvider, useAuth } from './Auth'
import { ToastProvider } from './Toast'
import HomePage from './HomePage'
import './premium.css'
import './farmer.css'
import FarmerHeader from './FarmerHeader'
import { Icon, scrollToSection } from './Visuals'
import { LanguagePicker } from './components/LanguagePicker'
import MillDetailsPage from './pages/public/MillDetailsPage'
import DashboardLayout from './layouts/DashboardLayout'
import CatalogueLayout from './layouts/CatalogueLayout'
import { DashboardRedirect, RequireAuth, StatusPage } from './app/Access'
import { dashboardPath, isFarmer } from './features/auth/access'
import { pageTitleKey } from './features/auth/pageTitle'
import './portal.css'
const MillFinder = lazy(() => import('./MillFinder'))
const ProfilePage = lazy(() => import('./AccountPages').then(module => ({ default: module.ProfilePage })))
const AdministrationPage = lazy(() => import('./Dashboard').then(module => ({ default: module.AdministrationPage })))
const DashboardPage = lazy(() => import('./Dashboard').then(module => ({ default: module.DashboardPage })))
const StatisticsPage = lazy(() => import('./Dashboard').then(module => ({ default: module.StatisticsPage })))
const MillsWorkspacePage = lazy(() => import('./MillWorkspace').then(module => ({ default: module.MillsWorkspacePage })))
const MillDetailPage = lazy(() => import('./MillWorkspace').then(module => ({ default: module.MillDetailPage })))
const AgentsWorkspacePage = lazy(() => import('./MillWorkspace').then(module => ({ default: module.AgentsWorkspacePage })))
const UsersWorkspacePage = lazy(() => import('./UsersWorkspace').then(module => ({ default: module.UsersWorkspacePage })))
const BookingDetailsPage = lazy(() => import('./BookingsWorkspace').then(module => ({ default: module.BookingDetailsPage })))
const BookingsWorkspacePage = lazy(() => import('./BookingsWorkspace').then(module => ({ default: module.BookingsWorkspacePage })))
const OperationsPage = lazy(() => import('./BookingsWorkspace').then(module => ({ default: module.OperationsPage })))
const PlanningPage = lazy(() => import('./BookingsWorkspace').then(module => ({ default: module.PlanningPage })))
const HarvestReportsPage = lazy(() => import('./HarvestReports').then(module => ({ default: module.HarvestReportsPage })))
const AuthPage = lazy(() => import('./pages/auth/AuthPage'))
const PasswordResetPage = lazy(() => import('./pages/auth/PasswordResetPage'))
const AccountActivationPage = lazy(() => import('./pages/auth/AccountActivationPage'))

export default function App() {
  return <AuthProvider><ToastProvider><AppContent /></ToastProvider></AuthProvider>
}

function AppContent() {
  const { t, i18n } = useTranslation(['common', 'landing'])
  const { user, pending } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  const previousPath = useRef(location.pathname)
  useEffect(() => {
    setMenuOpen(false)
    if (location.hash) requestAnimationFrame(() => scrollToSection(location.hash.slice(1)))
    else if (previousPath.current !== location.pathname) window.scrollTo({ top: 0, behavior: 'instant' })
    previousPath.current = location.pathname
  }, [location.pathname, location.hash])
  useEffect(() => {
    const mapped = pageTitleKey(location.pathname)
    if (!mapped || mapped.key === 'documentTitle') {
      document.title = t('landing:documentTitle')
      return
    }
    document.title = `${t(`${mapped.ns}:${mapped.key}`)} · ZitouNet`
  }, [t, i18n.resolvedLanguage, location.pathname])
  const authPage = ['/connexion', '/inscription', '/activation-compte', '/mot-de-passe-oublie', '/reinitialiser-mot-de-passe'].includes(location.pathname)
  const farmer = !!user && isFarmer(user)
  const staff = !!user && !farmer
  const staffShell = staff && /^\/(app(?:\/|$)|tableau-de-bord|reservations|gestion|agents|utilisateurs|profil|planning|operations|administration|statistiques|huileries|rapports)/.test(location.pathname)
  const showMarketingHeader = !authPage && !pending && !user
  if (!pending && user?.must_change_password && location.pathname !== '/profil' && !authPage) {
    return <Navigate replace to="/profil" />
  }
  return <>
    <a className="skip-link" href="#main-content">{t('landing:skip')}</a>
    {!authPage && farmer && <FarmerHeader />}
    {showMarketingHeader && <header className="app-header premium-header" onKeyDown={event => {
      if (menuOpen && event.key === 'Escape') {
        setMenuOpen(false)
        document.querySelector<HTMLButtonElement>('.menu-toggle')?.focus()
      }
    }}><div className="header-inner">
      <Link to="/" className="brand"><img src="/logo-zitounet.png" width="180" height="60" alt={t('brand')} /></Link>
      <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="site-controls" aria-label={t(menuOpen ? 'landing:closeMenu' : 'landing:menu')} onClick={() => setMenuOpen(!menuOpen)}><Icon name={menuOpen ? 'close' : 'menu'} /></button>
      <div className="site-controls" id="site-controls" data-open={menuOpen}>
      <nav className="primary-navigation" aria-label={t('landing:navigation')}>
        <Link to="/" aria-current={location.pathname === '/' ? 'page' : undefined}>{t('landing:harvestNav')}</Link>
        <Link to="/huileries" aria-current={location.pathname.startsWith('/huileries') ? 'page' : undefined}>{t('landing:findMill')}</Link>
        <Link to="/#comment-ca-marche">{t('landing:howButton')}</Link><Link to="/#a-propos">{t('landing:about')}</Link>
      </nav>
      <div className="header-actions">
        <AccountNavigation />
        <LanguagePicker />
      </div>
      </div>
    </div></header>}
    <div id={staffShell ? undefined : 'main-content'} tabIndex={-1}>
    <Suspense fallback={<main className="auth-loading"><p role="status">{t('loading')}</p></main>}>
    <Routes>
      <Route path="/" element={staff
        ? <Navigate replace to={user!.must_change_password ? '/profil' : dashboardPath(user!)} />
        : <HomePage />} />
      <Route path="/connexion" element={<AuthPage key="login" />} />
      <Route path="/inscription" element={<AuthPage key="register" register />} />
      <Route path="/activation-compte" element={<AccountActivationPage />} />
      <Route path="/mot-de-passe-oublie" element={<PasswordResetPage key="request-reset" />} />
      <Route path="/reinitialiser-mot-de-passe" element={<PasswordResetPage key="confirm-reset" confirm />} />
      <Route element={<CatalogueLayout />}>
        <Route path="/huileries" element={<Suspense fallback={<main className="workspace-page"><p role="status">{t('loading')}</p></main>}><MillFinder workspace={staff} /></Suspense>} />
        <Route path="/huileries/:id" element={<MillDetailsPage />} />
      </Route>
      <Route element={<RequireAuth><DashboardLayout /></RequireAuth>}>
        <Route path="/tableau-de-bord" element={<DashboardRedirect />} />
        {(['agriculteur', 'proprietaire', 'agent', 'admin'] as const).map(role => <Route key={role} path={`/app/${role}`}
          element={<RequireAuth role={role}>{role === 'agriculteur' ? <Navigate replace to="/" />
            : role === 'admin' ? <AdministrationPage /> : <DashboardPage />}</RequireAuth>} />)}
        <Route path="/reservations" element={<BookingsWorkspacePage />} />
        <Route path="/reservations/:id" element={<BookingDetailsPage />} />
        <Route path="/rapports" element={<HarvestReportsPage />} />
        <Route path="/gestion" element={<MillsWorkspacePage />} />
        <Route path="/gestion/:id" element={<MillDetailPage />} />
        <Route path="/agents" element={<AgentsWorkspacePage />} />
        <Route path="/utilisateurs" element={<UsersWorkspacePage />} />
        <Route path="/utilisateurs/archives" element={<UsersWorkspacePage archives />} />
        <Route path="/planning" element={<PlanningPage />} />
        <Route path="/operations" element={<OperationsPage />} />
        <Route path="/administration" element={<Navigate replace to="/app/admin" />} />
        <Route path="/profil" element={<ProfilePage />} />
        <Route path="/notifications" element={<DashboardRedirect />} />
        <Route path="/statistiques" element={<StatisticsPage />} />
      </Route>
      <Route path="/403" element={<StatusPage code={403} />} />
      <Route path="*" element={<StatusPage />} />
    </Routes>
    </Suspense>
    </div>
  </>
}
