import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { checkAvailability } from './api'
import { date, isoToTunisInput, number, tomorrowMorning, tunisInputToISO } from './format'
import BookingRequest from './BookingRequest'
import { useAuth } from './Auth'
import { Link } from 'react-router-dom'
import type { Booking, Mill, SlotSelection } from './types'
import SlotCalendar from './SlotCalendar'
import { joinWaitlist } from './workspaceApi'
import { Icon } from './Visuals'

const REASON_CODES = [
  'outside_opening', 'mill_closed', 'line_unavailable', 'slot_conflict',
  'inactive_line', 'inactive_mill', 'invalid_duration', 'operation_overrun',
] as const

export default function AvailabilityPanel({ mill, onClose, initialSlot, onBooked, embedded = false }: {
  mill: Mill; onClose: () => void; initialSlot?: SlotSelection
  onBooked?: (booking: Booking) => void
  embedded?: boolean
}) {
  const { t, i18n } = useTranslation(['bookings', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const { user } = useAuth()
  const [receipt, setReceipt] = useState<{ userId: number; booking: Booking } | null>(null)
  const [bookingError, setBookingError] = useState<{ userId: number; message: string } | null>(null)
  const [waitlistMessage, setWaitlistMessage] = useState('')
  const [waitlistBusy, setWaitlistBusy] = useState(false)
  const [quantity, setQuantity] = useState(initialSlot?.quantity ?? '1500')
  const [start, setStart] = useState(() => initialSlot ? isoToTunisInput(initialSlot.start) : tomorrowMorning())
  const [error, setError] = useState('')
  const [request, setRequest] = useState<{ quantity: string; start: string } | null>(null)
  const availability = useQuery({
    queryKey: ['availability', mill.id, request, language], enabled: request !== null,
    queryFn: ({ signal }) => checkAvailability(mill.id, request!.quantity, request!.start, signal),
  })
  const step = !request ? 1 : availability.isFetching ? 2 : availability.data ? (availability.data.disponible ? 3 : 2) : 2
  const hasResults = Boolean(request)

  function reasonLabel(code: string, fallback: string) {
    return REASON_CODES.includes(code as typeof REASON_CODES[number])
      ? t(`reasons.${code as typeof REASON_CODES[number]}`)
      : fallback
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setWaitlistMessage('')
    const value = Number(quantity)
    if (!/^\d+(\.\d{1,2})?$/.test(quantity) || !Number.isFinite(value) || value <= 0 || value > 99999999.99) {
      setError('invalidQuantity'); return
    }
    try {
      const iso = tunisInputToISO(start)
      if (Date.parse(iso) <= Date.now()) throw new Error('past')
      const next = { quantity, start: iso }
      if (request?.quantity === next.quantity && request.start === next.start) void availability.refetch()
      else setRequest(next)
    } catch { setError('invalidDate') }
  }

  async function enqueueWaitlist(lineId: number) {
    if (!request || !user || user.role !== 'agriculteur') return
    setWaitlistBusy(true)
    setWaitlistMessage('')
    try {
      await joinWaitlist({ ligne_id: lineId, quantite_kg: request.quantity, debut_souhaite: request.start })
      setWaitlistMessage(t('waitlistJoined'))
    } catch (err) {
      setWaitlistMessage(err instanceof Error ? err.message : t('common:networkError'))
    } finally {
      setWaitlistBusy(false)
    }
  }

  const formBlock = (
    <>
      <div className="avail-head">
        <div className="avail-head-copy">
          {embedded ? (
            <h3 id="availability-title">{t('checkTitle')}</h3>
          ) : (
            <>
              <span className="avail-badge"><Icon name="calendar" />{t('checkTitle')}</span>
              <h3 id="availability-title">{mill.nom}</h3>
              <p className="avail-meta">
                <Icon name="pin" />
                <span>{mill.adresse} · {mill.gouvernorat}</span>
              </p>
            </>
          )}
        </div>
        {!embedded && (
          <button type="button" className="avail-close" onClick={onClose} aria-label={t('common:close')}>
            <Icon name="close" />
          </button>
        )}
      </div>

      <ol className="booking-steps avail-steps" aria-label={t('stepsLabel')}>
        <li className={step >= 1 ? 'active' : ''} data-step="1">{t('stepQuantity')}</li>
        <li className={step >= 2 ? 'active' : ''} data-step="2">{t('stepCheck')}</li>
        <li className={step >= 3 ? 'active' : ''} data-step="3">{t('stepRequest')}</li>
      </ol>

      <form className="avail-form" onSubmit={submit} noValidate>
        <label className="avail-field avail-field-quantity" htmlFor="quantity">
          <span className="avail-field-label">{t('quantity')}</span>
          <span className="avail-field-control">
            <Icon name="oil" />
            <input id="quantity" type="number" min="0.01" step="0.01" inputMode="decimal" value={quantity}
              onChange={event => { setQuantity(event.target.value); setRequest(null); setWaitlistMessage('') }} />
          </span>
        </label>
        {!embedded && mill.capacite_totale_kg_h != null && (
          <p className="field-hint avail-hint">{t('capacityHint', {
            amount: number(Number(mill.capacite_totale_kg_h), language),
          })}</p>
        )}
        <label className="avail-field avail-field-start" htmlFor="slot-start">
          <span className="avail-field-label">{t('start')}</span>
          <span className="avail-field-control">
            <Icon name="clock" />
            <input id="slot-start" type="datetime-local" value={start} dir="ltr" step="any"
              onChange={event => { setStart(event.target.value); setRequest(null); setWaitlistMessage('') }} />
          </span>
        </label>
        {error && <p role="alert" className="error">{t(error)}</p>}
        <button className="primary-button avail-submit" disabled={availability.isFetching}>
          {!availability.isFetching && <Icon name="search" />}
          <span>{availability.isFetching ? t('checking') : t('check')}</span>
        </button>
      </form>
    </>
  )

  const resultsBlock = (
    <div className="avail-body">
      {embedded && hasResults && (
        <h4 className="avail-results-title">{t('deskResultsTitle')}</h4>
      )}
      {availability.error && <p role="alert" className="error">{availability.error.message || t('common:networkError')}</p>}

      {request && availability.data && (
        <div className="slot-results" aria-live="polite">
          {!availability.data.disponible && (
            <div className="saturation-banner" role="status">
              <strong>{t('saturated')}</strong>
              <p>{t('saturatedHelp')}</p>
            </div>
          )}
          {availability.data.disponible && (
            <p className="muted avail-result-label">
              <Icon name="info" />
              <span>{t('forQuantity', { amount: number(Number(request.quantity), language) })}</span>
            </p>
          )}
          {availability.data.lignes.length === 0 && <p>{t('noLines')}</p>}
          {availability.data.lignes.map(line => (
            <article key={line.ligne_id} className={`slot ${line.disponible ? 'slot-available' : 'slot-busy'}`}>
              <div className="slot-top">
                <span className="slot-icon" aria-hidden="true">
                  <Icon name={line.disponible ? 'check' : 'alert'} />
                </span>
                <div>
                  <strong>{line.nom}</strong>
                  {line.disponible && line.fin_prevue
                    ? <span className="slot-status">{t('available')}</span>
                    : <span className="slot-status slot-status-busy">{reasonLabel(line.code, line.message)}</span>}
                </div>
              </div>
              {line.disponible && line.fin_prevue ? (
                <>
                  <div className="slot-facts">
                    <span><Icon name="clock" />{t('duration', { amount: number(line.duree_minutes!, language) })}</span>
                    <span><Icon name="calendar" />{t('interval', { start: date(line.debut_prevu, language), end: date(line.fin_prevue, language) })}</span>
                  </div>
                  <BookingRequest
                    key={`${user?.id}-${line.ligne_id}-${request.quantity}-${request.start}`}
                    line={line.ligne_id}
                    returnTo={`/huileries/${mill.id}?${new URLSearchParams({ quantite: request.quantity, debut: request.start })}`}
                    quantity={request.quantity}
                    start={request.start}
                    onCreated={booking => {
                      setBookingError(null); setReceipt({ userId: user!.id, booking })
                      onBooked?.(booking)
                    }}
                    onFailed={message => setBookingError({ userId: user!.id, message })}
                  />
                </>
              ) : (
                user?.role === 'agriculteur' && ['slot_conflict', 'line_unavailable', 'outside_opening'].includes(line.code) && (
                  <button type="button" className="text-button" disabled={waitlistBusy}
                    onClick={() => void enqueueWaitlist(line.ligne_id)}>{t('joinWaitlist')}</button>
                )
              )}
            </article>
          ))}
        </div>
      )}

      {request && (
        <SlotCalendar
          key={`${mill.id}-${request.quantity}-${request.start}`}
          mill={mill.id}
          slot={request}
          onChoose={slot => { setStart(isoToTunisInput(slot.start)); setRequest(slot); setWaitlistMessage('') }}
        />
      )}

      {waitlistMessage && <p role="status" className="field-hint">{waitlistMessage}</p>}
      {bookingError && bookingError.userId === user?.id && <p role="alert" className="error">{bookingError.message}</p>}
      {receipt && receipt.userId === user?.id && (
        <div className="booking-receipt" role="status">
          <p>{t('auth:bookingCreated', { id: number(receipt.booking.id, language) })}</p>
          <p>{t('auth:quantity', { amount: number(Number(receipt.booking.quantite_estimee_kg), language) })}</p>
          <p>{t('interval', { start: date(receipt.booking.debut_prevu, language), end: date(receipt.booking.fin_prevue, language) })}</p>
          {receipt.booking.expire_le && <p>{t('auth:holdDeadline', { date: date(receipt.booking.expire_le, language) })}</p>}
          <Link to={`/reservations/${receipt.booking.id}`}>{t('auth:bookings')}</Link>
        </div>
      )}
      {request && <p className="privacy-note">{t('notReserved')}</p>}
    </div>
  )

  if (embedded) {
    return (
      <div className="availability-panel availability-panel-modern availability-panel-embedded" aria-labelledby="availability-title">
        <section className="avail-card avail-card-form">
          {formBlock}
        </section>
        {hasResults && (
          <section className="avail-card avail-card-results" aria-live="polite">
            {resultsBlock}
          </section>
        )}
      </div>
    )
  }

  return (
    <section className="availability-panel availability-panel-modern" aria-labelledby="availability-title">
      {formBlock}
      {resultsBlock}
    </section>
  )
}
