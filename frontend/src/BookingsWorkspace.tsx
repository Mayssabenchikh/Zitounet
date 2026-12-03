import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, createHarvestReport, getBooking } from './api'
import { StatusPage } from './app/Access'
import { useAuth } from './Auth'
import { isFarmer } from './features/auth/access'
import { date, number, timeOfDay, tomorrowMorning, tunisInputToISO } from './format'
import { bookingAction, filteredBookings, getHistory, getOperations, validateReplanProposal, type BookingFilters } from './workspaceApi'
import { AccountGate, Pager, QueryState, ResourceForm, usePrivateQuery, useWorkspaceMutation, type FormField } from './workspace'
import type { Booking, BookingAction } from './types'
import { AlternativeRequest } from './AlternativeRequest'
import DayAgenda from './DayAgenda'
import { BookingBreakdownRecommendations } from './RecommendationsPanel'
import { Icon } from './Visuals'

const statuses = ['en_attente', 'confirmee', 'a_replanifier', 'en_retard', 'absent', 'en_cours', 'terminee', 'refusee', 'annulee', 'expiree']
export function BookingsWorkspacePage() { return <AccountGate><BookingList /></AccountGate> }
export function PlanningPage() { return <AccountGate staff><BookingList planning /></AccountGate> }

function BookingList({ planning = false }: { planning?: boolean }) {
  const { t, i18n } = useTranslation(['workspace', 'auth', 'portal', 'common'])
  const { user } = useAuth()
  const language = i18n.resolvedLanguage ?? 'fr'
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
  const query = usePrivateQuery(['reservation-list', filters, page, planning],
    signal => filteredBookings(page, filters, signal, planning ? 100 : 5))
  const millId = filters.huilerie_id
  const hasActiveFilters = !planning && !!(filters.statut || filters.debut_apres || filters.debut_avant)
  const title = planning ? t('planning')
    : !user || isFarmer(user) ? t('auth:bookings')
      : (user.role === 'proprietaire' || user.role === 'admin' || user.is_administrator)
        ? t('portal:receivedBookings')
        : t('portal:millBookings')
  function applyBookingFilters(next: { status?: string; after?: string; before?: string }) {
    const nextStatus = next.status ?? status
    const nextAfter = next.after ?? after
    const nextBefore = next.before ?? before
    setInvalid(false)
    try {
      setFilters({
        ...(millId ? { huilerie_id: millId } : {}),
        ...(nextStatus ? { statut: nextStatus } : {}),
        ...(nextAfter ? { debut_apres: tunisInputToISO(nextAfter) } : {}),
        ...(nextBefore ? { debut_avant: tunisInputToISO(nextBefore) } : {}),
      })
      setPage(1)
    } catch { setInvalid(true) }
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (planning) {
      setInvalid(false)
      try {
        setFilters({ ...(millId ? { huilerie_id: millId } : {}), ...(status ? { statut: status } : {}), ...dayFilters(day) })
        setPage(1)
      } catch { setInvalid(true) }
      return
    }
    applyBookingFilters({})
  }
  function resetFilters() {
    setStatus(''); setAfter(''); setBefore(''); setInvalid(false)
    setFilters(millId ? { huilerie_id: millId } : {}); setPage(1)
  }
  const filterSummary = !planning && (
    hasActiveFilters
      ? [
          filters.statut ? t('filterSummaryStatus', { status: t(`statuses.${filters.statut}`) }) : null,
          filters.debut_apres ? t('filterSummaryFrom', { date: date(filters.debut_apres, language) }) : null,
          filters.debut_avant ? t('filterSummaryUntil', { date: date(filters.debut_avant, language) }) : null,
        ].filter(Boolean).join(' · ')
      : t('filterSummaryAll')
  )
  if (planning) {
    return <main className="workspace-page planning-workspace">
      <header className="planning-toolbar">
        <div className="planning-toolbar-copy">
          <span className="planning-toolbar-icon" aria-hidden="true"><Icon name="calendar" /></span>
          <div>
            <h1>{title}</h1>
            <p className="dashboard-intro">{t('planningHelp')}</p>
          </div>
        </div>
      </header>
      {invalid && <p role="alert" className="error">{t('invalidForm')}</p>}
      <div className="planning-panel">
        <QueryState query={query}>
          <DayAgenda day={day} bookings={query.data?.results ?? []} toolbar={
            <form className="planning-filter-form" onSubmit={submit}>
              <div className="planning-filter-field">
                <label htmlFor="planning-day">{t('day')}</label>
                <input id="planning-day" type="date" required dir="ltr" value={day}
                  onChange={event => setDay(event.target.value)} />
              </div>
              <div className="planning-filter-field">
                <label htmlFor="booking-status">{t('status')}</label>
                <select id="booking-status" value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="">{t('allStatuses')}</option>
                  {statuses.map(value => <option key={value} value={value}>{t(`statuses.${value}`)}</option>)}
                </select>
              </div>
              <div className="planning-filter-actions">
                <button className="primary-button planning-filter-submit">{t('filter')}</button>
                <div className="planning-total" role="status">
                  <span className="planning-total-label">{t('planningTotal')}</span>
                  <strong className="planning-total-value">
                    {number(query.data?.count ?? query.data?.results.length ?? 0, language)}
                  </strong>
                </div>
                {millId && <button type="button" className="text-button"
                  onClick={() => { setFilters({ ...filters, huilerie_id: undefined }); setPage(1) }}>{t('allMills')}</button>}
              </div>
            </form>
          } />
        </QueryState>
      </div>
    </main>
  }

  return <main className="workspace-page bookings-workspace">
    <header className="bookings-toolbar">
      <div className="bookings-toolbar-copy">
        <span className="bookings-toolbar-icon" aria-hidden="true"><Icon name="clock" /></span>
        <div>
          <h1>{title}</h1>
          <p className="dashboard-intro">{t('bookingScope')}</p>
        </div>
      </div>
    </header>

    <form className="bookings-filters" onSubmit={submit}>
      <fieldset className="bookings-filter-panel">
        <legend>{t('bookingFilters')}</legend>
        <div className="bookings-filter-grid">
          <div>
            <label htmlFor="booking-status">{t('status')}</label>
            <select id="booking-status" value={status} onChange={event => {
              const value = event.target.value; setStatus(value); applyBookingFilters({ status: value })
            }}>
              <option value="">{t('allStatuses')}</option>
              {statuses.map(value => <option key={value} value={value}>{t(`statuses.${value}`)}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="bookings-after">{t('startsAfter')}</label>
            <input id="bookings-after" type="datetime-local" dir="ltr" value={after}
              onChange={event => {
                const value = event.target.value; setAfter(value); applyBookingFilters({ after: value })
              }} />
          </div>
          <div>
            <label htmlFor="bookings-before">{t('startsBefore')}</label>
            <input id="bookings-before" type="datetime-local" dir="ltr" value={before}
              onChange={event => {
                const value = event.target.value; setBefore(value); applyBookingFilters({ before: value })
              }} />
          </div>
        </div>
        <div className="bookings-filter-bar">
          <p className={`bookings-filter-result${hasActiveFilters ? ' is-filtered' : ''}`} role="status">
            {t('filterSummaryLabel', { detail: filterSummary })}
          </p>
          <div className="bookings-filter-bar-actions">
            {millId && <button type="button" className="text-button" onClick={() => { setFilters({ ...filters, huilerie_id: undefined }); setPage(1) }}>{t('allMills')}</button>}
            <button type="button" className="bookings-reset-button" onClick={resetFilters}
              disabled={!hasActiveFilters && !status && !after && !before}
              aria-disabled={!hasActiveFilters && !status && !after && !before}>
              {t('resetFilters')}
            </button>
          </div>
        </div>
      </fieldset>
    </form>
    {invalid && <p role="alert" className="error">{t('invalidForm')}</p>}

    <section className="bookings-panel">
      <div className="bookings-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t(hasActiveFilters ? 'emptyFilteredBookings' : 'auth:emptyBookings')}</p>
            : <div className="bookings-table" role="table" aria-label={title}>
                <div className="bookings-table-head" role="row">
                  <span role="columnheader">{t('status')}</span>
                  <span role="columnheader">{t('millName')}</span>
                  <span role="columnheader">{t('bookingRef')}</span>
                  <span role="columnheader">{t('bookingLine')}</span>
                  <span role="columnheader">{t('bookingSlot')}</span>
                  <span role="columnheader">{t('bookingQuantity')}</span>
                  <span role="columnheader">{t('bookingNote')}</span>
                  <span role="columnheader" className="sr-only">{t('lineActions')}</span>
                </div>
                <div className="bookings-table-body" role="rowgroup">
                  {query.data?.results.map(booking => <BookingTableRows key={booking.id} booking={booking} />)}
                </div>
              </div>}
        </QueryState>
      </div>
      <div className="bookings-pagination">
        <p className="bookings-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, language) })}
        </p>
        <Pager data={query.data ?? { count: 0, next: null, previous: null, results: [] }}
          page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </section>
  </main>
}

export function dayFilters(day: string): BookingFilters {
  const start = tunisInputToISO(`${day}T00:00`)
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
  return { fin_apres: start, debut_avant: tunisInputToISO(`${next}T00:00`) }
}

function bookingActionFields(action: BookingAction, booking: Booking, t: (key: string) => string): FormField[] {
  if (action === 'terminer') return [
    { name: 'quantite_reelle_kg', label: t('actualQuantity'), type: 'decimal', required: true, value: booking.quantite_estimee_kg },
    { name: 'observation', label: t('observation'), type: 'textarea', maxLength: 5000 },
  ]
  if (action === 'rapport-recolte') return [
    { name: 'quantite_reelle_kg', label: t('actualQuantity'), type: 'decimal', required: true, value: booking.quantite_estimee_kg },
    { name: 'litres_reels', label: t('actualLitres'), type: 'decimal', required: true,
      value: booking.litres_estimes ?? '' },
    { name: 'paiement_final_tnd', label: t('finalPayment'), type: 'decimal', required: true, decimalPlaces: 3,
      allowZero: true, value: booking.paiement_estime_tnd ?? '' },
    { name: 'acidite_pct', label: t('acidity'), type: 'decimal', allowZero: true },
    { name: 'commentaire', label: t('reportComment'), type: 'textarea', maxLength: 5000 },
  ]
  if (action === 'replanifier') return [
    { name: 'debut_prevu', label: t('newStart'), type: 'datetime', required: true, value: tomorrowMorning() },
    { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 2000 },
  ]
  if (action === 'retard' || action === 'absent') return [
    { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 2000 },
  ]
  return [{ name: 'motif', label: t('reason'), type: 'textarea', maxLength: 2000, required: true }]
}

function bookingAllowedActions(booking: Booking, userId?: number): BookingAction[] {
  return booking.actions_autorisees ?? (booking.agriculteur_id === userId
    && ['en_attente', 'confirmee', 'a_replanifier', 'en_retard'].includes(booking.statut) ? ['annuler'] : [])
}

const confirmActions = ['confirmer', 'annuler', 'demarrer', 'valider-proposition'] as const
const decisionActions = ['confirmer', 'valider-proposition', 'demarrer', 'terminer', 'rapport-recolte'] as const
const adjustActions = ['a-replanifier', 'replanifier', 'retard', 'absent'] as const

function BookingActionPanel({ booking, onDone }: { booking: Booking; onDone?: () => void }) {
  const { t, i18n } = useTranslation(['workspace', 'auth', 'bookings', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const { user } = useAuth()
  const [action, setAction] = useState<BookingAction | null>(null)
  const [confirming, setConfirming] = useState<BookingAction | null>(null)
  const actions = bookingAllowedActions(booking, user?.id)
  const proposal = booking.proposition_replanification
  const fields = action ? bookingActionFields(action, booking, t) : []
  const canSeekAlternative = booking.statut === 'a_replanifier'
    && (booking.agriculteur_id === user?.id || actions.includes('replanifier'))
  const decisions = actions.filter(value => (decisionActions as readonly string[]).includes(value))
  const adjustments = actions.filter(value => (adjustActions as readonly string[]).includes(value))
  const cancelAction = actions.includes('annuler')
  const confirmMutation = useWorkspaceMutation(async () => {
    if (!confirming) return confirming
    if (confirming === 'valider-proposition') {
      await validateReplanProposal(booking.id, proposal?.notification_id ? { notification_id: proposal.notification_id } : {})
    } else {
      await bookingAction(booking.id, confirming, {})
    }
    return confirming
  }, () => { setConfirming(null); onDone?.() }, {
    successToast: action => (action ? t(`actionDone.${action}`) : t('saved')),
  })

  function requestAction(value: BookingAction) {
    if ((confirmActions as readonly string[]).includes(value)) {
      setAction(null)
      setConfirming(value)
      return
    }
    setConfirming(null)
    setAction(action === value ? null : value)
  }

  return <div className="booking-action-panel">
    {proposal?.debut_prevu && proposal.fin_prevue && <div className="booking-proposal-card" role="status">
      <div className="booking-proposal-head">
        <span className="booking-proposal-icon" aria-hidden="true"><Icon name="calendar" /></span>
        <div>
          <p className="booking-proposal-title">{t('proposalPendingTitle')}</p>
          <p className="booking-proposal-mill">{proposal.huilerie_nom ?? booking.huilerie_nom}</p>
        </div>
      </div>
      <p className="booking-proposal-slot">
        <strong>{date(proposal.debut_prevu, language)}</strong>
        <span aria-hidden="true">→</span>
        <strong>{date(proposal.fin_prevue, language)}</strong>
      </p>
      <p className="field-hint">{t('proposalValidateHelp')}</p>
    </div>}

    {booking.statut === 'a_replanifier' && (
      <section className="booking-section booking-section-reco" aria-label={t('bookings:breakdownRecommendationsTitle')}>
        <BookingBreakdownRecommendations booking={booking} />
      </section>
    )}

    {confirming && (
      <div className="booking-confirm-alert" role="alertdialog" aria-labelledby={`booking-confirm-title-${booking.id}`}
        aria-describedby={`booking-confirm-desc-${booking.id}`}>
        <div className="booking-confirm-copy">
          <p className="booking-confirm-eyebrow">{t('confirmActionEyebrow')}</p>
          <h3 id={`booking-confirm-title-${booking.id}`}>{t(`confirmActions.${confirming}.title`)}</h3>
          <p id={`booking-confirm-desc-${booking.id}`}>{t(`confirmActions.${confirming}.body`, {
            id: number(booking.id, language),
            mill: booking.huilerie_nom,
          })}</p>
        </div>
        {confirmMutation.error && <p role="alert" className="error">{confirmMutation.error.message}</p>}
        <div className="booking-confirm-actions">
          <button type="button" className="secondary-button booking-action-btn" disabled={confirmMutation.isPending}
            onClick={() => setConfirming(null)}>
            {t('common:close')}
          </button>
          <button type="button"
            className={`booking-action-btn ${confirming === 'annuler' ? 'booking-action-danger' : 'primary-button'}`}
            disabled={confirmMutation.isPending}
            aria-busy={confirmMutation.isPending}
            onClick={() => confirmMutation.mutate(undefined)}>
            {confirmMutation.isPending ? t('actionWorking') : t(`actions.${confirming}`)}
          </button>
        </div>
      </div>
    )}

    {(actions.length > 0 || canSeekAlternative) && !confirming && (
      <section className="booking-section" aria-label={t('actionsSection')}>
        {decisions.length > 0 && <>
          <p className="booking-section-label">{t('decisionActions')}</p>
          <div className="booking-action-grid">
            {decisions.map(value => (
              <button key={value} type="button" className="primary-button booking-action-btn"
                onClick={() => requestAction(value as BookingAction)}>
                {t(`actions.${value}`)}
              </button>
            ))}
          </div>
        </>}
        {(adjustments.length > 0 || canSeekAlternative) && <>
          <p className="booking-section-label">{t('adjustActions')}</p>
          <div className="booking-action-grid">
            {adjustments.map(value => (
              <button key={value} type="button"
                className={`secondary-button booking-action-btn${action === value ? ' is-active' : ''}`}
                onClick={() => requestAction(value as BookingAction)}>
                {t(`actions.${value}`)}
              </button>
            ))}
            {canSeekAlternative && (
              <Link className="secondary-button booking-action-btn" to="/huileries" onClick={() => onDone?.()}>
                <Icon name="search" />
                <span>{t('findAlternative')}</span>
              </Link>
            )}
          </div>
        </>}
        {cancelAction && (
          <div className="booking-action-danger-row">
            <button type="button" className="booking-action-btn booking-action-danger"
              onClick={() => requestAction('annuler')}>
              {t('auth:cancelBooking')}
            </button>
          </div>
        )}
      </section>
    )}

    {action && actions.includes(action) && !confirming && (
      <div className="booking-action-form">
        <ResourceForm key={action} title={t(`actions.${action}`)}
          note={t(action === 'replanifier' ? 'rescheduleHelp'
            : action === 'rapport-recolte' ? 'harvestReportHelp' : 'serverCheck')}
          fields={fields}
          save={body => action === 'rapport-recolte'
            ? createHarvestReport(booking.id, body as {
              quantite_reelle_kg: string; litres_reels: string; paiement_final_tnd: string
              acidite_pct?: string; commentaire?: string
            }).then(() => booking)
            : bookingAction(booking.id, action, body)}
          onSaved={() => { setAction(null); onDone?.() }}
          successToast={t(`actionDone.${action}`)} />
      </div>
    )}

    {canSeekAlternative && !confirming && <AlternativeRequest booking={booking.id} />}
  </div>
}

function useModalDialog(open: boolean, onClose: () => void) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    const onDialogClose = () => onCloseRef.current()
    node.addEventListener('close', onDialogClose)
    if (open) {
      if (!node.open) node.showModal()
    } else if (node.open) {
      node.close()
    }
    return () => {
      node.removeEventListener('close', onDialogClose)
    }
  }, [open])
  return dialogRef
}

function BookingActionsDialog({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation(['workspace', 'auth', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const dialogRef = useModalDialog(open, close)
  const actions = bookingAllowedActions(booking, user?.id)
  const hasExtras = booking.statut === 'a_replanifier' || Boolean(booking.proposition_replanification?.debut_prevu)
  if (actions.length === 0 && !hasExtras) return null
  return <>
    <button type="button" className="bookings-tool-btn bookings-manage-button"
      onClick={() => setOpen(true)}>
      <Icon name="settings" />
      <span>{t('manageBooking')}</span>
    </button>
    {createPortal(
      <dialog ref={dialogRef} className="agents-dialog mills-dialog bookings-actions-dialog"
        aria-labelledby={`booking-actions-title-${booking.id}`}
        onCancel={event => { event.preventDefault(); close() }}>
        <div className="agents-dialog-body mills-dialog-body bookings-actions-body">
          <div className="agents-dialog-head">
            <div className="agents-dialog-title">
              <span className="agents-dialog-badge" aria-hidden="true"><Icon name="settings" /></span>
              <div>
                <h2 id={`booking-actions-title-${booking.id}`}>{t('manageBooking')}</h2>
                <p>{t('manageBookingHelp')}</p>
              </div>
            </div>
            <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          <div className="booking-actions-meta">
            <div className="booking-actions-meta-main">
              <span className={`badge status-${booking.statut}`}>{booking.statut_libelle}</span>
              <strong className="booking-actions-mill">{booking.huilerie_nom}</strong>
            </div>
            <div className="booking-actions-meta-details">
              <span>{t('auth:bookingNumber', { id: number(booking.id, language) })}</span>
              <span>{booking.ligne_nom}</span>
              <span className="booking-actions-slot">
                {date(booking.debut_prevu, language)}
                <span aria-hidden="true"> → </span>
                {date(booking.fin_prevue, language)}
              </span>
            </div>
          </div>
          <BookingActionPanel booking={booking} onDone={close} />
        </div>
      </dialog>,
      document.body,
    )}
  </>
}

function BookingActions({ booking }: { booking: Booking }) {
  return <BookingActionsDialog booking={booking} />
}

function BookingTableRows({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const note = booking.motif_decision
    || (booking.statut === 'en_attente' && booking.expire_le
      ? t('auth:holdDeadline', { date: date(booking.expire_le, language) })
      : '')
  const slotFull = `${date(booking.debut_prevu, language)} → ${date(booking.fin_prevue, language)}`
  const slotLabel = `${date(booking.debut_prevu, language)} → ${timeOfDay(booking.fin_prevue, language)}`
  return <article className="bookings-row" data-status={booking.statut} role="row">
    <div role="cell"><span className={`badge status-${booking.statut}`}>{booking.statut_libelle}</span></div>
    <div role="cell" className="bookings-mill-name">{booking.huilerie_nom}</div>
    <div role="cell">{t('auth:bookingNumber', { id: number(booking.id, language) })}</div>
    <div role="cell">{booking.ligne_nom}</div>
    <div role="cell" className="bookings-slot-cell" title={slotFull}>{slotLabel}</div>
    <div role="cell">{t('auth:quantity', { amount: number(Number(booking.quantite_estimee_kg), language) })}</div>
    <div role="cell" className="bookings-note-cell">{note || '—'}</div>
    <div role="cell" className="bookings-table-actions">
      <div className="bookings-row-tools">
        <BookingActionsDialog booking={booking} />
        <HistoryPanel booking={booking.id} />
      </div>
    </div>
  </article>
}

function BookingCard({ booking }: { booking: Booking }) {
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const language = i18n.resolvedLanguage ?? 'fr'
  return <article className={`booking-card status-border-${booking.statut}`}>
    <div className="booking-card-head">
      <span className={`badge status-${booking.statut}`}>{booking.statut_libelle}</span>
      <HistoryPanel booking={booking.id} />
    </div>
    <h2>{booking.huilerie_nom}</h2>
    <p>{t('auth:bookingNumber', { id: number(booking.id, language) })} · {booking.ligne_nom}</p>
    <p>{date(booking.debut_prevu, language)} → {date(booking.fin_prevue, language)}</p>
    <p>{t('auth:quantity', { amount: number(Number(booking.quantite_estimee_kg), language) })}</p>
    {booking.type_olive_nom && <p>{t('oliveTypeValue', { name: booking.type_olive_nom })}</p>}
    {booking.litres_estimes != null && (
      <p>{t('estimatedLitres', { amount: number(Number(booking.litres_estimes), language) })}</p>
    )}
    {booking.paiement_estime_tnd != null && (
      <p>{t('estimatedPayment', { amount: number(Number(booking.paiement_estime_tnd), language) })}</p>
    )}
    {booking.has_rapport && <p className="field-hint">{t('reportAlreadySent')}</p>}
    {booking.statut === 'en_attente' && booking.expire_le && <p>{t('auth:holdDeadline', { date: date(booking.expire_le, language) })}</p>}
    {booking.motif_decision && <p>{booking.motif_decision}</p>}
    <BookingActions booking={booking} />
  </article>
}

function HistoryPanel({ booking }: { booking: number }) {
  const { t, i18n } = useTranslation(['workspace', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const dialogRef = useModalDialog(open, close)
  const query = usePrivateQuery(['history', booking], signal => getHistory(booking, signal), open)
  return <>
    <button type="button" className="bookings-tool-btn bookings-history-button"
      aria-label={t('history')}
      onClick={() => setOpen(true)}>
      <Icon name="clock" />
      <span>{t('historyShort')}</span>
    </button>
    {createPortal(
      <dialog ref={dialogRef} className="agents-dialog mills-dialog bookings-history-dialog"
        aria-labelledby={`history-title-${booking}`}
        onCancel={event => { event.preventDefault(); close() }}>
        <div className="agents-dialog-body mills-dialog-body bookings-history-body">
          <div className="agents-dialog-head">
            <div className="agents-dialog-title">
              <span className="agents-dialog-badge" aria-hidden="true"><Icon name="clock" /></span>
              <div>
                <h2 id={`history-title-${booking}`}>{t('historyTitle')}</h2>
                <p>{t('historyHelp', { id: number(booking, language) })}</p>
              </div>
            </div>
            <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={close}>
              <Icon name="close" />
            </button>
          </div>
          {open && (
            <QueryState query={query}>
              {query.data?.results.length === 0
                ? <p className="empty-state">{t('noHistory')}</p>
                : <ol className="bookings-history-list">{query.data?.results.map(item => <li key={item.id}>
                    <div className="bookings-history-item">
                      <span className={`badge status-${item.nouveau_statut}`}>{t(`statuses.${item.nouveau_statut}`)}</span>
                      <time dateTime={item.created_at}>{date(item.created_at, language)}</time>
                    </div>
                    {item.motif && <p>{item.motif}</p>}
                  </li>)}</ol>}
            </QueryState>
          )}
        </div>
      </dialog>,
      document.body,
    )}
  </>
}

export function OperationsPage() { return <AccountGate staff><Operations /></AccountGate> }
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
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const [page, setPage] = useState(1)
  const query = usePrivateQuery(['operations', page], signal => getOperations(page, {}, signal, 5))
  return <main className="workspace-page operations-workspace">
    <header className="operations-toolbar">
      <div className="operations-toolbar-copy">
        <span className="operations-toolbar-icon" aria-hidden="true"><Icon name="oil" /></span>
        <div>
          <h1>{t('operations')}</h1>
          <p className="dashboard-intro">{t('operationsHelp')}</p>
        </div>
      </div>
    </header>
    <section className="operations-panel">
      <div className="operations-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t('noOperations')}</p>
            : <div className="operations-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('bookingRef')}</th>
                      <th scope="col">{t('actualStart')}</th>
                      <th scope="col">{t('actualEnd')}</th>
                      <th scope="col">{t('bookingQuantity')}</th>
                      <th scope="col">{t('observation')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data?.results.map(operation => (
                      <tr key={operation.id}>
                        <td>
                          <Link className="operations-booking-link" to={`/reservations/${operation.reservation_id}`}>
                            {t('auth:bookingNumber', { id: number(operation.reservation_id, language) })}
                          </Link>
                        </td>
                        <td>{operation.debut_reel ? date(operation.debut_reel, language) : '—'}</td>
                        <td>
                          {operation.fin_reelle
                            ? date(operation.fin_reelle, language)
                            : <span className="operations-ongoing">{t('ongoing')}</span>}
                        </td>
                        <td>
                          {operation.quantite_reelle_kg != null
                            ? t('auth:quantity', { amount: number(Number(operation.quantite_reelle_kg), language) })
                            : '—'}
                        </td>
                        <td className="operations-note-cell">{operation.observation || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </QueryState>
      </div>
      <div className="operations-pagination">
        <p className="operations-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, language) })}
        </p>
        <Pager data={query.data ?? { count: 0, next: null, previous: null, results: [] }}
          page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </section>
  </main>
}
