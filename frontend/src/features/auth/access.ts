import type { UserProfile } from '../../types'

export type AppRole = 'agriculteur' | 'proprietaire' | 'agent' | 'admin'

export const isAdministrator = (user: UserProfile) => Boolean(user.is_administrator || user.role === 'admin')
export const dashboardRole = (user: UserProfile): AppRole => isAdministrator(user) ? 'admin' : user.role
export const dashboardPath = (user: UserProfile) => dashboardRole(user) === 'agriculteur' ? '/' : `/app/${dashboardRole(user)}`
export const isFarmer = (user: UserProfile) => user.role === 'agriculteur' && !isAdministrator(user)
export const isStaffUser = (user: UserProfile) => !isFarmer(user)
export const isMillOperator = (user: UserProfile) => {
  const role = dashboardRole(user)
  return role === 'proprietaire' || role === 'agent' || role === 'admin'
}
export const canManageAgents = (user: UserProfile) => {
  const role = dashboardRole(user)
  return role === 'proprietaire' || role === 'admin'
}

/** Routes métier autorisées hors pages publiques /auth. */
export function roleAllowsPath(pathname: string, user: UserProfile) {
  const role = dashboardRole(user)
  if (pathname.startsWith('/administration') || pathname.startsWith('/utilisateurs')) return role === 'admin'
  if (pathname.startsWith('/agents')) return canManageAgents(user)
  if (pathname.startsWith('/gestion')) return isMillOperator(user)
  if (pathname.startsWith('/planning') || pathname.startsWith('/operations')) return isMillOperator(user)
  if (pathname.startsWith('/reservations') || pathname.startsWith('/profil') || pathname.startsWith('/statistiques')) return true
  if (pathname.startsWith('/huileries') || pathname === '/' || pathname.startsWith('/app/')) return true
  return false
}
/** Libellé court pour la chrome (jamais l’email en clair dans la sidebar). */
export function displayName(user: UserProfile) {
  const full = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim()
  if (full) return full
  const username = user.username?.trim()
  if (username && !username.includes('@')) return username
  return user.email.split('@')[0] || username || 'ZitouNet'
}
export function displayInitials(user: UserProfile) {
  const name = displayName(user)
  return name.split(/\s+/).slice(0, 2).map(part => part[0]?.toLocaleUpperCase()).join('') || '•'
}
export function permittedPath(pathname: string, user: UserProfile) {
  if (pathname.startsWith('/app/')) return pathname === dashboardPath(user)
  if (!/^\/(reservations(?:\/\d+)?|profil|planning|operations|gestion(?:\/\d+)?|agents|utilisateurs(?:\/archives)?|statistiques|administration)$/.test(pathname)
    && !/^\/huileries(?:\/\d+)?$/.test(pathname)
    && pathname !== '/') {
    return false
  }
  return roleAllowsPath(pathname, user)
}
export function safeReturn(value: string | null, user: UserProfile) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s\u0000-\u001f]/.test(value)) return dashboardPath(user)
  try {
    const url = new URL(value, 'https://zitounet.invalid')
    if (url.origin !== 'https://zitounet.invalid' || !permittedPath(url.pathname, user)) return dashboardPath(user)
    return url.pathname + url.search + url.hash
  } catch { return dashboardPath(user) }
}
