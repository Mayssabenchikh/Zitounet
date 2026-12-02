import { request, upload, write } from './api'
import type { AgentAccount, AssignableAgent, PredictionStatus, Booking, BookingAction, BookingHistory, Incident,
  InternalNotification, Line, ManagedMill, Member, Opening, Operation, Page, SlotCalendar, Statistics, UserProfile,
  Indicators, WaitlistEntry } from './types'

type Body = Record<string, unknown>
function query(values: Record<string, string | number | undefined>) {
  return new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => [key, String(value)])).toString()
}
export const getManagedMills = (page: number, signal?: AbortSignal) => request<Page<ManagedMill>>(`/api/gestion/huileries/?page=${page}`, undefined, signal)
export const getManagedMill = (id: number, signal?: AbortSignal) => request<ManagedMill>(`/api/gestion/huileries/${id}/`, undefined, signal)
export const saveMill = (body: Body, id?: number) => write<ManagedMill>(`/api/gestion/huileries/${id ? `${id}/` : ''}`, body, id ? 'PATCH' : 'POST')
export const archiveMill = (id: number) => write<ManagedMill>(`/api/gestion/huileries/${id}/archiver/`, {})
export const uploadMillPhoto = (id: number, file: File) => {
  const body = new FormData()
  body.append('photo', file)
  return upload<ManagedMill>(`/api/gestion/huileries/${id}/photo/`, body)
}
export const savePosition = (id: number, body: Body) => write(`/api/huileries/${id}/localisation/`, body, 'PATCH')
export const getLines = (id: number, page: number, signal?: AbortSignal) => request<Page<Line>>(`/api/gestion/huileries/${id}/lignes/?page=${page}`, undefined, signal)
export const saveLine = (mill: number, body: Body, id?: number) => write<Line>(id ? `/api/gestion/lignes/${id}/` : `/api/gestion/huileries/${mill}/lignes/`, body, id ? 'PATCH' : 'POST')
export const getOpenings = (id: number, page: number, signal?: AbortSignal) =>
  request<Page<Opening>>(`/api/gestion/huileries/${id}/horaires/?page=${page}&page_size=100`, undefined, signal)
export const saveOpening = (mill: number, body: Body, id?: number) => write<Opening>(id ? `/api/gestion/horaires/${id}/` : `/api/gestion/huileries/${mill}/horaires/`, body, id ? 'PATCH' : 'POST')
export const getIncidents = (line: number, page: number, signal?: AbortSignal) => request<Page<Incident>>(`/api/gestion/lignes/${line}/incidents/?page=${page}`, undefined, signal)
export const createIncident = (line: number, body: Body) => write<Incident>(`/api/gestion/lignes/${line}/incidents/`, body)
export const changeIncident = (id: number, action: 'prolonger' | 'resoudre' | 'annuler', body: Body) => write<Incident>(`/api/gestion/incidents/${id}/${action}/`, body)
export const getMembers = (mill: number, page: number, signal?: AbortSignal) => request<Page<Member>>(`/api/gestion/huileries/${mill}/membres/?page=${page}`, undefined, signal)
export const getAssignableAgents = (mill: number, signal?: AbortSignal) =>
  request<{ count: number; results: AssignableAgent[] }>(`/api/gestion/huileries/${mill}/agents-disponibles/`, undefined, signal)
export const getAgentAccounts = (page: number, signal?: AbortSignal) =>
  request<Page<AgentAccount>>(`/api/gestion/agents/?page=${page}`, undefined, signal)
export const createAgentAccount = (body: Body) => write<AgentAccount>('/api/gestion/agents/', body)
export const getAgentAccount = (id: number, signal?: AbortSignal) =>
  request<AgentAccount>(`/api/gestion/agents/${id}/`, undefined, signal)
export const updateAgentAccount = (id: number, body: Body) => write<AgentAccount>(`/api/gestion/agents/${id}/`, body, 'PATCH')
export const deactivateAgentAccount = (id: number) => write<AgentAccount>(`/api/gestion/agents/${id}/desactiver/`, {})
export const saveMember = (mill: number, body: Body) => write<Member>(`/api/gestion/huileries/${mill}/membres/`, body)
export const revokeMember = (mill: number, user: number) => write<Member>(`/api/gestion/huileries/${mill}/membres/${user}/retirer/`, {})
export const getStatistics = (signal?: AbortSignal) => request<Statistics>('/api/statistiques/', undefined, signal)
export interface IndicatorFilters { debut?: string; fin?: string; inclure_fictives?: string }
export const getIndicators = (filters: IndicatorFilters, signal?: AbortSignal) => request<Indicators>(`/api/indicateurs/${Object.keys(filters).length ? `?${query({ ...filters })}` : ''}`, undefined, signal)
export const proposeAlternative = (id: number, body: Body) => write<InternalNotification>(`/api/reservations/${id}/alternatives/`, body)
export const getPredictionStatus = (signal?: AbortSignal) => request<PredictionStatus>('/api/predictions/etat/', undefined, signal)
export const getNotifications = (page: number, signal?: AbortSignal, unreadOnly = false) =>
  request<Page<InternalNotification>>(`/api/notifications/?page=${page}${unreadOnly ? '&non_lues=true' : ''}`, undefined, signal)
export const readNotification = (id: number) => write<InternalNotification>(`/api/notifications/${id}/lire/`, {})
export const getUsers = (page: number, signal?: AbortSignal, archives = false) =>
  request<Page<UserProfile>>(`/api/auth/utilisateurs/?page=${page}${archives ? '&archives=true' : ''}`, undefined, signal)
export const createUser = (body: Body) => write<UserProfile>('/api/auth/utilisateurs/', body)
export const getUser = (id: number, signal?: AbortSignal) =>
  request<UserProfile>(`/api/auth/utilisateurs/${id}/`, undefined, signal)
export const updateUser = (id: number, body: Body) => write<UserProfile>(`/api/auth/utilisateurs/${id}/`, body, 'PATCH')
export const deactivateUser = (id: number) => write<UserProfile>(`/api/auth/utilisateurs/${id}/desactiver/`, {})
export const reactivateUser = (id: number) => write<UserProfile>(`/api/auth/utilisateurs/${id}/reactiver/`, {})
export const deleteUser = (id: number) => write<void>(`/api/auth/utilisateurs/${id}/supprimer/`, {})
export interface BookingFilters { statut?: string; huilerie_id?: string; debut_apres?: string; debut_avant?: string; fin_apres?: string }
export const filteredBookings = (page: number, filters: BookingFilters, signal?: AbortSignal, pageSize = 5) =>
  request<Page<Booking>>(`/api/reservations/?${query({ page, page_size: pageSize, ...filters })}`, undefined, signal)
export const bookingAction = (id: number, action: BookingAction, body: Body) => write<Booking>(`/api/reservations/${id}/${action}/`, body)
export const validateReplanProposal = (id: number, body: Body = {}) =>
  write<Booking>(`/api/reservations/${id}/valider-proposition/`, body)
export const joinWaitlist = (body: Body) => write<WaitlistEntry>('/api/liste-attente/', body)
export const getWaitlist = (page: number, signal?: AbortSignal) =>
  request<Page<WaitlistEntry>>(`/api/liste-attente/?page=${page}`, undefined, signal)
export const cancelWaitlist = (id: number, body: Body = {}) =>
  write<WaitlistEntry>(`/api/liste-attente/${id}/annuler/`, body)
export const getHistory = (id: number, signal?: AbortSignal) =>
  request<Page<BookingHistory>>(`/api/reservations/${id}/historique/?page=1&page_size=100`, undefined, signal)
export const getOperations = (page: number, filters: BookingFilters, signal?: AbortSignal, pageSize = 5) =>
  request<Page<Operation>>(`/api/operations/?${query({ page, page_size: pageSize, ...filters })}`, undefined, signal)
export const getSlotCalendar = (mill: number, quantity: string, start: string, end: string, signal?: AbortSignal) =>
  request<SlotCalendar>(`/api/huileries/${mill}/creneaux/`, { quantite_kg: quantity, debut_prevu: start, fin: end }, signal)
