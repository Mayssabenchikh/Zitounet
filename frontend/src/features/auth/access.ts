import type { UserProfile } from '../../types'

export const isAdministrator = (user: UserProfile) => Boolean(user.is_administrator || user.role === 'admin')
export const dashboardRole = (user: UserProfile) => isAdministrator(user) ? 'admin' : user.role
export const dashboardPath = (user: UserProfile) => dashboardRole(user) === 'agriculteur' ? '/' : `/app/${dashboardRole(user)}`
export const isFarmer = (user: UserProfile) => user.role === 'agriculteur' && !isAdministrator(user)
export const isStaffUser = (user: UserProfile) => !isFarmer(user)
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
  if (pathname === '/administration') return isAdministrator(user)
  return /^\/(reservations(?:\/\d+)?|profil|planning|operations|gestion(?:\/\d+)?|statistiques)$/.test(pathname)
    || /^\/huileries(?:\/\d+)?$/.test(pathname)
}
export function safeReturn(value: string | null, user: UserProfile) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s\u0000-\u001f]/.test(value)) return dashboardPath(user)
  try {
    const url = new URL(value, 'https://zitounet.invalid')
    if (url.origin !== 'https://zitounet.invalid' || !permittedPath(url.pathname, user)) return dashboardPath(user)
    return url.pathname + url.search + url.hash
  } catch { return dashboardPath(user) }
}
