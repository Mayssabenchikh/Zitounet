import i18n from './i18n'
import type {
  Availability, Booking, BookingPage, HarvestEstimate, HarvestReport, LoginOTPChallenge, Mill,
  MillPage, OliveType, Page, Recommendations, SearchFilters, SearchPoint, Session, UserProfile,
} from './types'

function errorMessages(value: unknown): string[] {
  if (value && typeof value === 'object') {
    if ('message' in value && typeof value.message === 'string') return [value.message]
    return Object.values(value).flatMap(errorMessages)
  }
  return []
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) { super(message); this.status = status }
}

async function readJson(response: Response) {
  // Les mocks de tests n’exposent parfois que json() ; le navigateur a text().
  if (typeof response.text !== 'function') return response.json()
  const text = await response.text()
  if (!text) return {}
  try { return JSON.parse(text) as unknown }
  catch {
    throw new ApiError(i18n.t('networkError'), response.status || 502)
  }
}

export async function request<T>(url: string, body?: unknown, signal?: AbortSignal,
  method?: string, csrfToken?: string): Promise<T> {
  let response: Response
  let data: unknown
  try {
    response = await fetch(url, {
      method: method ?? (body === undefined ? 'GET' : 'POST'), signal,
      headers: { 'Accept-Language': i18n.resolvedLanguage ?? 'fr',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}) },
      credentials: 'same-origin',
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    data = await readJson(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (error instanceof ApiError) throw error
    throw new Error(i18n.t('networkError'))
  }
  if (!response.ok) {
    throw new ApiError(errorMessages(data).join(' ') || i18n.t('networkError'), response.status)
  }
  return data as T
}

export function getSession(signal?: AbortSignal) { return request<Session>('/api/auth/session/', undefined, signal) }

export async function write<T>(url: string, body: unknown, method = 'POST') {
  // Jeton actuel : Django le renouvelle lors de la connexion. Aucun secret n'est persisté en JS.
  const session = await getSession()
  return request<T>(url, body, undefined, method, session.csrfToken)
}

export async function upload<T>(url: string, form: FormData, method = 'POST') {
  const session = await getSession()
  let response: Response
  let data: unknown
  try {
    response = await fetch(url, {
      method, credentials: 'same-origin', body: form,
      headers: {
        'Accept-Language': i18n.resolvedLanguage ?? 'fr',
        ...(session.csrfToken ? { 'X-CSRFToken': session.csrfToken } : {}),
      },
    })
    data = await readJson(response)
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (error instanceof ApiError) throw error
    throw new Error(i18n.t('networkError'))
  }
  if (!response.ok) {
    throw new ApiError(errorMessages(data).join(' ') || i18n.t('networkError'), response.status)
  }
  return data as T
}

export function signIn(username: string, password: string) {
  return write<Session | LoginOTPChallenge>('/api/auth/connexion/', { username, password })
}
export function verifyLoginOtp(challenge: string, code: string) {
  return write<Session>('/api/auth/connexion/otp/', { challenge, code })
}
export function resendLoginOtp(challenge: string) {
  return write<LoginOTPChallenge>('/api/auth/connexion/otp/renvoyer/', { challenge })
}
export function isLoginOtpChallenge(payload: Session | LoginOTPChallenge): payload is LoginOTPChallenge {
  return 'otpRequired' in payload && payload.otpRequired === true
}
export function signUp(username: string, email: string, password: string, role: string,
  profile: Partial<Pick<UserProfile, 'first_name' | 'last_name' | 'phone_number'>> = {}) {
  return write<{ message: string }>('/api/auth/inscription/', { username, email, password, role,
    ...profile, preferred_language: i18n.resolvedLanguage ?? 'fr' })
}
export const requestAccountActivation = (email: string) =>
  write<{ message: string }>('/api/auth/activation/renvoyer/', { email })
export const activateAccount = (token: string) =>
  write<{ message: string }>('/api/auth/activation/', { token })
export const changePassword = (current_password: string, new_password: string) =>
  write<Session>('/api/auth/mot-de-passe/', { current_password, new_password })
export const requestPasswordReset = (email: string) => write<{ message: string; delivery: 'console' | 'email' }>(
  '/api/auth/mot-de-passe-oublie/', { email })
export const confirmPasswordReset = (uid: string, token: string, new_password: string, confirmation: string) =>
  write<{ message: string }>('/api/auth/reinitialiser-mot-de-passe/', { uid, token, new_password, confirmation })
export function signOut() { return write<Session>('/api/auth/deconnexion/', {}) }
export function updateProfile(data: Partial<Pick<UserProfile, 'email' | 'first_name' | 'last_name' | 'phone_number' | 'preferred_language'>>) {
  return write<UserProfile>('/api/auth/profil/', data, 'PATCH')
}
export function createBooking(line: number, quantity: string, start: string, typeOliveId: number) {
  return write<Booking>('/api/reservations/', {
    ligne_id: line, quantite_kg: quantity, debut_prevu: start, type_olive_id: typeOliveId,
  })
}
export function getOliveTypes(signal?: AbortSignal) {
  return request<OliveType[]>('/api/huileries/types-olive/', undefined, signal)
}
export function createOliveType(body: {
  nom_fr: string; nom_ar?: string; nom_en?: string; rendement_huile_pct?: string
}) {
  return write<OliveType>('/api/huileries/types-olive/', body)
}
export function estimateHarvest(millId: number, typeOliveId: number, quantity: string, signal?: AbortSignal) {
  return request<HarvestEstimate>(`/api/huileries/${millId}/estimation-recolte/`, {
    type_olive_id: typeOliveId, quantite_kg: quantity,
  }, signal)
}
export function getHarvestReports(page: number, signal?: AbortSignal) {
  return request<Page<HarvestReport>>(`/api/rapports-recolte/?page=${page}`, undefined, signal)
}
export function getHarvestReport(id: number, signal?: AbortSignal) {
  return request<HarvestReport>(`/api/rapports-recolte/${id}/`, undefined, signal)
}
export function createHarvestReport(bookingId: number, body: {
  quantite_reelle_kg: string; litres_reels: string; paiement_final_tnd: string
  acidite_pct?: string; commentaire?: string
}) {
  return write<HarvestReport>(`/api/reservations/${bookingId}/rapport-recolte/`, body)
}
export function getBookings(page: number, signal?: AbortSignal) {
  return request<BookingPage>(`/api/reservations/?page=${page}`, undefined, signal)
}
export function cancelBooking(id: number) { return write<Booking>(`/api/reservations/${id}/annuler/`, {}) }
export const getBooking = (id: number, signal?: AbortSignal) => request<Booking>(`/api/reservations/${id}/`, undefined, signal)

export function findMills(filters: SearchFilters, page: number, signal?: AbortSignal) {
  if (filters.point) {
    return request<MillPage>(`/api/huileries/proches/?page=${page}`,
      { ...filters.point, rayon_km: filters.rayon_km,
        ...(filters.gouvernorat ? { gouvernorat: filters.gouvernorat } : {}) }, signal)
  }
  const query = new URLSearchParams({ page: String(page) })
  if (filters.gouvernorat) query.set('gouvernorat', filters.gouvernorat)
  return request<MillPage>(`/api/huileries/?${query}`, undefined, signal)
}

export function checkAvailability(id: number, quantity: string, start: string, signal?: AbortSignal) {
  return request<Availability>(`/api/huileries/${id}/disponibilite/`,
    { quantite_kg: quantity, debut_prevu: start }, signal)
}

export const getPublicMill = (id: number, signal?: AbortSignal) => request<Mill>(`/api/huileries/${id}/`, undefined, signal)

export function findRecommendations(id: number, point: SearchPoint, quantity: string, start: string,
  radius: number, wait: number, signal?: AbortSignal, contexte: 'saturation' | 'panne' = 'saturation') {
  return request<Recommendations>('/api/huileries/recommandations/', {
    ...point, quantite_kg: quantity, debut_prevu: start, rayon_km: radius,
    attente_max_minutes: wait, huilerie_initiale_id: id, contexte,
  }, signal)
}
