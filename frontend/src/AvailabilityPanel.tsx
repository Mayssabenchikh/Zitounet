import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { checkAvailability } from './api'
import { date, isoToTunisInput, number, tomorrowMorning, tunisInputToISO } from './format'
import RecommendationPanel from './RecommendationPanel'
import BookingRequest from './BookingRequest'
import { useAuth } from './Auth'
import { Link } from 'react-router-dom'
import type { Booking, Mill, Recommendation, SearchPoint, SlotSelection } from './types'
import SlotCalendar from './SlotCalendar'

export default function AvailabilityPanel({ mill, onClose, initialSlot, origin, radius, onSelect, onBooked }: {
  mill: Mill; onClose: () => void; initialSlot?: SlotSelection; origin?: SearchPoint; radius: number
  onSelect: (item: Recommendation, quantity: string) => void
  onBooked?: (booking: Booking) => void
}) {
  const { t, i18n } = useTranslation(['bookings', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const { user } = useAuth()
  const [receipt, setReceipt] = useState<{ userId: number; booking: Booking } | null>(null)
  const [bookingError, setBookingError] = useState<{ userId: number; message: string } | null>(null)
  const [quantity, setQuantity] = useState(initialSlot?.quantity ?? '1500')
  const [start, setStart] = useState(() => initialSlot ? isoToTunisInput(initialSlot.start) : tomorrowMorning())
  const [error, setError] = useState('')
  const [request, setRequest] = useState<{ quantity: string; start: string } | null>(null)
  const [alternatives, setAlternatives] = useState(false)
  const availability = useQuery({
    queryKey: ['availability', mill.id, request, language], enabled: request !== null,
    queryFn: ({ signal }) => checkAvailability(mill.id, request!.quantity, request!.start, signal),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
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

  return <section className="availability-panel" aria-labelledby="availability-title">
    <div className="panel-heading"><div>
      <p className="eyebrow">{t('checkTitle')}</p><h3 id="availability-title">{mill.nom}</h3>
    </div><button type="button" className="icon-button" onClick={onClose} aria-label={t('common:close')}>×</button></div>
    <form onSubmit={submit} noValidate>
      <label htmlFor="quantity">{t('quantity')}</label>
      <input id="quantity" type="number" min="0.01" step="0.01" inputMode="decimal" value={quantity}
        onChange={event => { setQuantity(event.target.value); setRequest(null); setAlternatives(false) }} />
      <label htmlFor="slot-start">{t('start')}</label>
      <input id="slot-start" type="datetime-local" value={start} dir="ltr" step="any"
        onChange={event => { setStart(event.target.value); setRequest(null); setAlternatives(false) }} />
      {error && <p role="alert" className="error">{t(error)}</p>}
      <button className="primary-button" disabled={availability.isFetching}>
        {availability.isFetching ? t('checking') : t('check')}
      </button>
    </form>
    {request && <SlotCalendar key={`${mill.id}-${request.quantity}-${request.start}`} mill={mill.id} slot={request}
      onChoose={slot => { setStart(isoToTunisInput(slot.start)); setRequest(slot); setAlternatives(false) }} />}
    {availability.error && <p role="alert" className="error">{availability.error.message || t('common:networkError')}</p>}
    {request && availability.data && <div className="slot-results" aria-live="polite">
      <p className="muted">{t('forQuantity', { amount: number(Number(request.quantity), language) })}</p>
      {!availability.data.disponible && <strong>{t('unavailable')}</strong>}
      {availability.data.lignes.length === 0 && <p>{t('noLines')}</p>}
      {availability.data.lignes.map(line => <article key={line.ligne_id} className={`slot ${line.disponible ? 'slot-available' : ''}`}>
        <strong>{line.nom}</strong>
        {line.disponible && line.fin_prevue ? <>
          <span className="slot-status">{t('available')}</span>
          <p>{t('duration', { amount: number(line.duree_minutes!, language) })}</p>
          <p>{t('interval', { start: date(line.debut_prevu, language), end: date(line.fin_prevue, language) })}</p>
          <BookingRequest key={`${user?.id}-${line.ligne_id}-${request.quantity}-${request.start}`} line={line.ligne_id}
            returnTo={`/huileries/${mill.id}?${new URLSearchParams({ quantite: request.quantity, debut: request.start })}`}
            quantity={request.quantity} start={request.start} onCreated={booking => {
              setBookingError(null); setReceipt({ userId: user!.id, booking })
              onBooked?.(booking)
            }} onFailed={message => setBookingError({ userId: user!.id, message })} />
        </> : <p>{line.message}</p>}
      </article>)}
    </div>}
    {bookingError && bookingError.userId === user?.id && <p role="alert" className="error">{bookingError.message}</p>}
    {receipt && receipt.userId === user?.id && <div className="booking-receipt" role="status">
      <p>{t('auth:bookingCreated', { id: number(receipt.booking.id, language) })}</p>
      <p>{t('auth:quantity', { amount: number(Number(receipt.booking.quantite_estimee_kg), language) })}</p>
      <p>{t('interval', { start: date(receipt.booking.debut_prevu, language), end: date(receipt.booking.fin_prevue, language) })}</p>
      {receipt.booking.expire_le && <p>{t('auth:holdDeadline', { date: date(receipt.booking.expire_le, language) })}</p>}
      <Link to={`/reservations/${receipt.booking.id}`}>{t('auth:bookings')}</Link>
    </div>}
    {request && availability.data && <>
      {availability.data.disponible && !alternatives && <button type="button" className="text-button"
        onClick={() => setAlternatives(true)}>{t('recommendations:findOthers')}</button>}
      {(!availability.data.disponible || alternatives) && <RecommendationPanel mill={mill} slot={request}
        origin={origin} radius={radius} onSelect={onSelect} />}
    </>}
    <p className="privacy-note">{t('notReserved')}</p>
  </section>
}
