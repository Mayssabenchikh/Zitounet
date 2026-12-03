/** Titre de document par route (i18n keys relative to common/portal/workspace/auth/landing). */
export function pageTitleKey(pathname: string): { ns: string; key: string } | null {
  if (pathname === '/' || pathname === '') return { ns: 'landing', key: 'documentTitle' }
  if (pathname.startsWith('/app/')) return { ns: 'portal', key: 'overview' }
  if (pathname.startsWith('/reservations')) return { ns: 'auth', key: 'bookings' }
  if (pathname.startsWith('/rapports')) return { ns: 'farmer', key: 'myReports' }
  if (pathname.startsWith('/planning')) return { ns: 'workspace', key: 'planning' }
  if (pathname.startsWith('/operations')) return { ns: 'workspace', key: 'operations' }
  if (pathname.startsWith('/gestion')) return { ns: 'workspace', key: 'manageMills' }
  if (pathname.startsWith('/agents')) return { ns: 'workspace', key: 'agentsPageTitle' }
  if (pathname.startsWith('/utilisateurs/archives')) return { ns: 'workspace', key: 'usersArchiveTitle' }
  if (pathname.startsWith('/utilisateurs')) return { ns: 'workspace', key: 'usersPageTitle' }
  if (pathname.startsWith('/administration')) return { ns: 'workspace', key: 'administration' }
  if (pathname.startsWith('/profil')) return { ns: 'auth', key: 'profile' }
  if (pathname.startsWith('/huileries')) return { ns: 'workspace', key: 'findMill' }
  if (pathname.startsWith('/connexion') || pathname.startsWith('/inscription')) return { ns: 'auth', key: 'login' }
  return null
}
