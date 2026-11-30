import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, getBooking } from './api'
import { StatusPage } from './app/Access'
import { useAuth } from './Auth'
import { date, number, tomorrowMorning, tunisInputToISO } from './format'
import { bookingAction, filteredBookings, getHistory, getOperations, type BookingFilters } from './workspaceApi'
import { AccountGate, ActionButton, Pager, QueryState, ResourceForm, usePrivateQuery, WorkspaceNav, type FormField } from './workspace'
import type { Booking, BookingAction } from './types'
import { AlternativeRequest } from './AlternativeRequest'

const statuses = ['en_attente', 'confirmee', 'a_replanifier', 'en_cours', 'terminee', 'refusee', 'annulee', 'expiree']
export function BookingsWorkspacePage() { return <AccountGate><BookingList /></AccountGate> }
export function PlanningPage() { return <AccountGate><BookingList planning /></AccountGate> }

function BookingList({ planning = false }: { planning?: boolean }) {
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const [params] = useSearchParams()
  const [day, setDay] = useState(() => tomorrowMorning().slice(0, 10))
  const [status, setStatus] = useState('')
  const [after, setAfter] = useState('')
  const [before, setBefore] = useState('')
  const [filters, setFilters] = useState<BookingFilters>(() => {
    const initial: BookingFilters = { huilerie_id: params.get('huilerie') ?? undefined }
    return planning ? { ...initial, ...dayFilters(tomorrowMorning().slice(0, 10)) } : initial
  })
  const [page, setPage] = useState(1)
  const [invalid, setInvalid] = useState(false)
  const query = usePrivateQuery(['reservation-list', filters, page], signal => filteredBookings(page, filters, signal))
  function submit(event: FormEvent) {
    event.preventDefault(); setInvalid(false)
    try {
      setFilters({ huilerie_id: filters.huilerie_id, ...(status ? { statut: status } : {}),
        ...(planning ? dayFilters(day) : { ...(after ? { debut_apres: tunisInputToISO(after) } : {}),
          ...(before ? { debut_avant: tunisInputToISO(before) } : {}) }) })
      setPage(1)
    } catch { setInvalid(true) }
  }
  return <main className="workspace-page"><WorkspaceNav /><h1>{t(planning ? 'planning' : 'auth:bookings')}</h1>
    <p className="field-hint">{t(planning ? 'planningHelp' : 'bookingScope')}</p>
    <form className="filter-form" onSubmit={submit}>
      {planning ? <div><label htmlFor="planning-day">{t('day')}</label><input id="planning-day" type="date" required dir="ltr"
        value={day} onChange={event => setDay(event.target.value)} /></div> : <>
        <div><label htmlFor="bookings-after">{t('startsAfter')}</label><input id="bookings-after" type="datetime-local" dir="ltr"
          value={after} onChange={event => setAfter(event.target.value)} /></div>
        <div><label htmlFor="bookings-before">{t('startsBefore')}</label><input id="bookings-before" type="datetime-local" dir="ltr"
          value={before} onChange={event => setBefore(event.target.value)} /></div>
      </>}
      <div><label htmlFor="booking-status">{t('status')}</label><select id="booking-status" value={status} onChange={event => setStatus(event.target.value)}>
        <option value="">{t('allStatuses')}</option>{statuses.map(value => <option key={value} value={value}>{t(`statuses.${value}`)}</option>)}
      </select></div>
      <button className="primary-button">{t('filter')}</button>
      {filters.huilerie_id && <button type="button" className="text-button" onClick={() => { setFilters({ ...filters, huilerie_id: undefined }); setPage(1) }}>{t('allMills')}</button>}
    </form>
    {invalid && <p role="alert" className="error">{t('invalidForm')}</p>}
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('auth:emptyBookings')}</p>}
      {query.data && <p className="field-hint">{t('total', { amount: number(query.data.count, i18n.resolvedLanguage ?? 'fr') })}</p>}
      <div className={planning ? 'daily-agenda' : 'bookings-list'}>{query.data?.results.map(booking => <BookingCard key={booking.id} booking={booking} />)}</div>
      <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
    </QueryState>
  </main>
}

export function dayFilters(day: string): BookingFilters {
  const start = tunisInputToISO(`${day}T00:00`)
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
  return { fin_apres: start, debut_avant: tunisInputToISO(`${next}T00:00`) }
}

function BookingCard({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const { user } = useAuth()
  const [action, setAction] = useState<BookingAction | null>(null)
  const actions = booking.actions_autorisees ?? (booking.agriculteur_id === user?.id
    && ['en_attente', 'confirmee', 'a_replanifier'].includes(booking.statut) ? ['annuler'] : [])
  let fields: FormField[] = []
  if (action === 'terminer') fields = [
    { name: 'quantite_reelle_kg', label: t('actualQuantity'), type: 'decimal', required: true, value: booking.quantite_estimee_kg },
    { name: 'observation', label: t('observation'), type: 'textarea', maxLength: 5000 },
  ]
  else if (action === 'replanifier') fields = [
    { name: 'debut_prevu', label: t('newStart'), type: 'datetime', required: true, value: tomorrowMorning() },
    { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 2000 },
  ]
  else fields = [{ name: 'motif', label: t('reason'), type: 'textarea', maxLength: 2000, required: true }]
  return <article className={`booking-card status-border-${booking.statut}`}>
    <span className={`badge status-${booking.statut}`}>{booking.statut_libelle}</span><h2>{booking.huilerie_nom}</h2>
    <p>{t('auth:bookingNumber', { id: number(booking.id, language) })} · {booking.ligne_nom}</p>
    <p>{date(booking.debut_prevu, language)} → {date(booking.fin_prevue, language)}</p>
    <p>{t('auth:quantity', { amount: number(Number(booking.quantite_estimee_kg), language) })}</p>
    {booking.statut === 'en_attente' && booking.expire_le && <p>{t('auth:holdDeadline', { date: date(booking.expire_le, language) })}</p>}
    {booking.motif_decision && <p>{booking.motif_decision}</p>}
    <div className="button-row">{actions.map(value => ['confirmer', 'annuler', 'demarrer'].includes(value)
      ? <ActionButton key={value} action={() => bookingAction(booking.id, value as BookingAction, {})}>
        {t(value === 'annuler' ? 'auth:cancelBooking' : `actions.${value}`)}</ActionButton>
      : <button key={value} type="button" className="text-button" onClick={() => setAction(action === value ? null : value as BookingAction)}>{t(`actions.${value}`)}</button>)}</div>
    {action && actions.includes(action) && <ResourceForm key={action} title={t(`actions.${action}`)} note={t(action === 'replanifier' ? 'rescheduleHelp' : 'serverCheck')}
      fields={fields} save={body => bookingAction(booking.id, action, body)} onSaved={() => setAction(null)} />}
    {booking.statut === 'a_replanifier' && <Link to="/huileries">{t('findAlternative')}</Link>}
    {booking.statut === 'a_replanifier' && (booking.agriculteur_id === user?.id || actions.includes('replanifier')) && <AlternativeRequest booking={booking.id} />}
    <HistoryPanel booking={booking.id} />
  </article>
}

function HistoryPanel({ booking }: { booking: number }) {
  const { t, i18n } = useTranslation('workspace')
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const query = usePrivateQuery(['history', booking, page], signal => getHistory(booking, page, signal), open)
  return <details className="history-panel" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t('history')}</summary>{open && <QueryState query={query}>
      <ol>{query.data?.results.map(item => <li key={item.id}>
        <strong>{t(`statuses.${item.nouveau_statut}`)}</strong> · {date(item.created_at, i18n.resolvedLanguage ?? 'fr')}
        {item.motif && <p>{item.motif}</p>}
      </li>)}</ol><Pager data={query.data} page={page} setPage={setPage} />
    </QueryState>}
  </details>
}

export function OperationsPage() { return <AccountGate><Operations /></AccountGate> }
export function BookingDetailsPage() {
  const { id } = useParams()
  const { t } = useTranslation('auth')
  const valid = /^\d+$/.test(id ?? '') && Number.isSafeInteger(Number(id)) && Number(id) > 0
  const query = usePrivateQuery(['booking', id], signal => getBooking(Number(id), signal), valid)
  if (!valid || query.error instanceof ApiError && query.error.status === 404) return <StatusPage />
  return <main className="workspace-page"><Link to="/reservations">← {t('bookings')}</Link><h1>{t('bookingNumber', { id })}</h1>
    <QueryState query={query}>{query.data && <>
      {query.data.statut === 'en_attente' && <p className="booking-receipt" role="status">{t('bookingCreated', { id })}</p>}
      <BookingCard booking={query.data} />
    </>}</QueryState></main>
}
function Operations() {
  const { t, i18n } = useTranslation('workspace')
  const [page, setPage] = useState(1)
  const query = usePrivateQuery(['operations', page], signal => getOperations(page, {}, signal))
  return <main className="workspace-page"><WorkspaceNav /><h1>{t('operations')}</h1>
    <p>{t('operationsHelp')}</p><QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noOperations')}</p>}
      {query.data?.results.map(operation => <article className="management-card" key={operation.id}>
        <h2>{t('operationBooking', { id: number(operation.reservation_id, i18n.resolvedLanguage ?? 'fr') })}</h2>
        {operation.debut_reel && <p>{t('actualStart')}: {date(operation.debut_reel, i18n.resolvedLanguage ?? 'fr')}</p>}
        <p>{operation.fin_reelle ? `${t('actualEnd')}: ${date(operation.fin_reelle, i18n.resolvedLanguage ?? 'fr')}` : t('ongoing')}</p>
        {operation.quantite_reelle_kg != null && <p>{t('auth:quantity', { amount: number(Number(operation.quantite_reelle_kg), i18n.resolvedLanguage ?? 'fr') })}</p>}
        {operation.observation && <p>{operation.observation}</p>}
      </article>)}<Pager data={query.data} page={page} setPage={setPage} />
    </QueryState>
  </main>
}
