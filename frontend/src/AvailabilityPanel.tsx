import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { checkAvailability, createOliveType, estimateHarvest, getOliveTypes } from './api'
import { date, isoToTunisInput, number, tomorrowMorning, tunisInputToISO } from './format'
import BookingRequest from './BookingRequest'
import { useAuth } from './Auth'
import { Link } from 'react-router-dom'
import type { Booking, Mill, SlotSelection } from './types'
import RecommendationsPanel from './RecommendationsPanel'
import SlotCalendar from './SlotCalendar'
import { joinWaitlist } from './workspaceApi'
import { Icon } from './Visuals'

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
  const client = useQueryClient()
  const canAddOliveType = user?.role === 'agriculteur' && !user.is_administrator
  const [receipt, setReceipt] = useState<{ userId: number; booking: Booking } | null>(null)
  const [bookingError, setBookingError] = useState<{ userId: number; message: string } | null>(null)
  const [waitlistMessage, setWaitlistMessage] = useState('')
  const [waitlistBusy, setWaitlistBusy] = useState(false)
  const [quantity, setQuantity] = useState(initialSlot?.quantity ?? '1500')
  const [oliveTypeId, setOliveTypeId] = useState('')
  const [addingOliveType, setAddingOliveType] = useState(false)
  const [start, setStart] = useState(() => initialSlot ? isoToTunisInput(initialSlot.start) : tomorrowMorning())
  const [error, setError] = useState('')
  const [request, setRequest] = useState<{ quantity: string; start: string; typeOliveId: number } | null>(null)
  const oliveTypes = useQuery({
    queryKey: ['olive-types', language],
    queryFn: ({ signal }) => getOliveTypes(signal),
  })
  const quantityValid = /^\d+(\.\d{1,2})?$/.test(quantity) && Number(quantity) > 0
  const estimate = useQuery({
    queryKey: ['harvest-estimate', mill.id, oliveTypeId, quantity, language],
    enabled: Boolean(oliveTypeId) && quantityValid,
    queryFn: ({ signal }) => estimateHarvest(mill.id, Number(oliveTypeId), quantity, signal),
  })
  const availability = useQuery({
    queryKey: ['availability', mill.id, request, language], enabled: request !== null,
    queryFn: ({ signal }) => checkAvailability(mill.id, request!.quantity, request!.start, signal),
  })
  const booked = Boolean(receipt && receipt.userId === user?.id)
  const step = booked ? 3
    : !request ? 1
      : availability.isFetching ? 2
        : availability.data ? (availability.data.disponible ? 3 : 2) : 2
  const hasResults = Boolean(request)

  function reasonLabel(code: string, fallback: string) {
    return REASON_CODES.includes(code as typeof REASON_CODES[number])
      ? t(`reasons.${code as typeof REASON_CODES[number]}`)
      : fallback
  }

  function resetResults() {
    setRequest(null)
    setWaitlistMessage('')
    setReceipt(null)
    setBookingError(null)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setWaitlistMessage('')
    setReceipt(null)
    setBookingError(null)
    const value = Number(quantity)
    if (!/^\d+(\.\d{1,2})?$/.test(quantity) || !Number.isFinite(value) || value <= 0 || value > 99999999.99) {
      setError('invalidQuantity'); return
    }
    if (!oliveTypeId) {
      setError('invalidOliveType'); return
    }
    try {
      const iso = tunisInputToISO(start)
      if (Date.parse(iso) <= Date.now()) throw new Error('past')
      const next = { quantity, start: iso, typeOliveId: Number(oliveTypeId) }
      if (request?.quantity === next.quantity && request.start === next.start
        && request.typeOliveId === next.typeOliveId) void availability.refetch()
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

  const closeOliveTypeDialog = useCallback(() => {
    setAddingOliveType(false)
  }, [])

  const onOliveTypeCreated = useCallback(async (id: number) => {
    await client.invalidateQueries({ queryKey: ['olive-types'] })
    setOliveTypeId(String(id))
    setAddingOliveType(false)
    setRequest(null)
    setWaitlistMessage('')
    setReceipt(null)
    setBookingError(null)
  }, [client])

  const estimateBlock = estimate.data && (
    <div className="harvest-estimate" role="status" aria-live="polite">
      <div className="harvest-estimate-head">
        <span className="harvest-estimate-badge"><Icon name="chart" />{t('estimateTitle')}</span>
        {estimate.data.type_olive_nom && (
          <span className="harvest-estimate-variety">{estimate.data.type_olive_nom}</span>
        )}
      </div>
      <div className="harvest-estimate-metrics">
        <div className="harvest-estimate-metric harvest-estimate-metric-oil">
          <span className="harvest-estimate-metric-icon" aria-hidden="true"><Icon name="oil" /></span>
          <div className="harvest-estimate-metric-copy">
            <span className="harvest-estimate-metric-label">{t('estimateLitresLabel')}</span>
            <strong className="harvest-estimate-metric-value">
              {number(Number(estimate.data.litres_estimes), language)}
              <span className="harvest-estimate-metric-unit"> L</span>
            </strong>
          </div>
        </div>
        <div className="harvest-estimate-metric harvest-estimate-metric-pay">
          <span className="harvest-estimate-metric-icon" aria-hidden="true"><Icon name="box" /></span>
          <div className="harvest-estimate-metric-copy">
            <span className="harvest-estimate-metric-label">{t('estimatePaymentLabel')}</span>
            <strong className="harvest-estimate-metric-value">
              {number(Number(estimate.data.paiement_estime_tnd), language)}
              <span className="harvest-estimate-metric-unit"> TND</span>
            </strong>
          </div>
        </div>
      </div>
      <dl className="harvest-estimate-meta">
        <div>
          <dt>{t('estimateYieldLabel')}</dt>
          <dd>{number(Number(estimate.data.rendement_huile_pct), language)}&nbsp;%</dd>
        </div>
        <div>
          <dt>{t('estimateTariffLabel')}</dt>
          <dd>{number(Number(estimate.data.tarif_tnd_kg), language)}&nbsp;TND/kg</dd>
        </div>
      </dl>
      <p className="harvest-estimate-note">
        <Icon name="info" />
        <span>{t('estimateDisclaimer')}</span>
      </p>
    </div>
  )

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
        <div className="avail-head-actions">
          {canAddOliveType && (
            <button type="button" className="primary-button avail-add-olive-btn"
              onClick={() => setAddingOliveType(true)}>
              <Icon name="plus" />
              <span>{t('addOliveType')}</span>
            </button>
          )}
          {!embedded && (
            <button type="button" className="avail-close" onClick={onClose} aria-label={t('common:close')}>
              <Icon name="close" />
            </button>
          )}
        </div>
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
              onChange={event => {
                setQuantity(event.target.value)
                resetResults()
              }} />
          </span>
        </label>
        <div className="avail-field avail-field-olive">
          <label className="avail-field-label" htmlFor="olive-type">{t('oliveType')}</label>
          <span className="avail-field-control">
            <select id="olive-type" value={oliveTypeId} required
              onChange={event => {
                setOliveTypeId(event.target.value)
                resetResults()
              }}>
              <option value="">{t('oliveTypePlaceholder')}</option>
              {(oliveTypes.data ?? []).map(variety => (
                <option key={variety.id} value={variety.id}>{variety.nom}</option>
              ))}
            </select>
          </span>
        </div>
        <label className="avail-field avail-field-start" htmlFor="slot-start">
          <span className="avail-field-label">{t('start')}</span>
          <span className="avail-field-control">
            <Icon name="clock" />
            <input id="slot-start" type="datetime-local" value={start} dir="ltr" step="any"
              title={t('startHint')}
              onChange={event => {
                setStart(event.target.value)
                resetResults()
              }} />
          </span>
        </label>
        <button className="primary-button avail-submit" disabled={availability.isFetching && !booked}>
          {!(availability.isFetching && !booked) && <Icon name="search" />}
          <span>{availability.isFetching && !booked ? t('checking') : t('check')}</span>
        </button>
        {oliveTypes.error && <p role="alert" className="error">{oliveTypes.error.message}</p>}
        {!embedded && mill.capacite_totale_kg_h != null && (
          <p className="field-hint avail-hint">{t('capacityHint', {
            amount: number(Number(mill.capacite_totale_kg_h), language),
          })}</p>
        )}
        {error && <p role="alert" className="error">{t(error)}</p>}
        {estimate.isFetching && <p className="field-hint avail-estimate-status" role="status">{t('estimating')}</p>}
        {estimate.error && <p role="alert" className="error avail-estimate-status">{estimate.error.message}</p>}
        {estimateBlock}
      </form>
    </>
  )

  const resultsBlock = (
    <div className="avail-body">
      {embedded && hasResults && !booked && (
        <h4 className="avail-results-title">{t('deskResultsTitle')}</h4>
      )}
      {availability.error && !booked && (
        <p role="alert" className="error">{availability.error.message || t('common:networkError')}</p>
      )}

      {booked && receipt && (
        <div className="booking-receipt booking-receipt-modern" role="status">
          <div className="booking-receipt-head">
            <span className="booking-receipt-badge"><Icon name="check" />{t('receiptTitle')}</span>
            <strong className="booking-receipt-id">
              {t('auth:bookingCreated', { id: number(receipt.booking.id, language) })}
            </strong>
          </div>
          <div className="booking-receipt-metrics">
            <div className="booking-receipt-metric">
              <span className="booking-receipt-metric-label">{t('receiptQuantity')}</span>
              <strong>{number(Number(receipt.booking.quantite_estimee_kg), language)} kg</strong>
            </div>
            {receipt.booking.type_olive_nom && (
              <div className="booking-receipt-metric">
                <span className="booking-receipt-metric-label">{t('oliveType')}</span>
                <strong>{receipt.booking.type_olive_nom}</strong>
              </div>
            )}
            {receipt.booking.litres_estimes != null && (
              <div className="booking-receipt-metric booking-receipt-metric-oil">
                <span className="booking-receipt-metric-label">{t('estimateLitresLabel')}</span>
                <strong>{number(Number(receipt.booking.litres_estimes), language)} L</strong>
              </div>
            )}
            {receipt.booking.paiement_estime_tnd != null && (
              <div className="booking-receipt-metric booking-receipt-metric-pay">
                <span className="booking-receipt-metric-label">{t('estimatePaymentLabel')}</span>
                <strong>{number(Number(receipt.booking.paiement_estime_tnd), language)} TND</strong>
              </div>
            )}
          </div>
          <div className="booking-receipt-slot">
            <Icon name="calendar" />
            <div>
              <p>{t('interval', {
                start: date(receipt.booking.debut_prevu, language),
                end: date(receipt.booking.fin_prevue, language),
              })}</p>
              {receipt.booking.expire_le && (
                <p className="booking-receipt-deadline">
                  {t('auth:holdDeadline', { date: date(receipt.booking.expire_le, language) })}
                </p>
              )}
            </div>
          </div>
          <Link className="primary-button booking-receipt-cta" to="/reservations">
            <Icon name="arrow" />
            <span>{t('auth:bookings')}</span>
          </Link>
        </div>
      )}

      {!booked && request && availability.data && (
        <div className="slot-results" aria-live="polite">
          {!availability.data.disponible && (
            <>
              <div className="saturation-banner" role="status">
                <strong>{t('saturated')}</strong>
                <p>{t('saturatedHelp')}</p>
              </div>
              <RecommendationsPanel mill={mill} quantity={request.quantity} start={request.start} />
            </>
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
                    key={`${user?.id}-${line.ligne_id}-${request.quantity}-${request.start}-${request.typeOliveId}`}
                    line={line.ligne_id}
                    returnTo={`/huileries/${mill.id}?${new URLSearchParams({ quantite: request.quantity, debut: request.start })}`}
                    quantity={request.quantity}
                    start={request.start}
                    typeOliveId={request.typeOliveId}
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

      {!booked && request && (
        <SlotCalendar
          key={`${mill.id}-${request.quantity}-${request.start}`}
          mill={mill.id}
          slot={request}
          onChoose={slot => {
            setStart(isoToTunisInput(slot.start))
            setRequest({ ...slot, typeOliveId: request.typeOliveId })
            setWaitlistMessage('')
            setReceipt(null)
            setBookingError(null)
          }}
        />
      )}

      {waitlistMessage && <p role="status" className="field-hint">{waitlistMessage}</p>}
      {bookingError && bookingError.userId === user?.id && <p role="alert" className="error">{bookingError.message}</p>}
      {!booked && request && <p className="privacy-note">{t('notReserved')}</p>}
    </div>
  )

  const oliveDialog = canAddOliveType ? (
    <AddOliveTypeDialog open={addingOliveType} onClose={closeOliveTypeDialog} onCreated={onOliveTypeCreated} />
  ) : null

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
        {oliveDialog}
      </div>
    )
  }

  return (
    <section className="availability-panel availability-panel-modern" aria-labelledby="availability-title">
      {formBlock}
      {resultsBlock}
      {oliveDialog}
    </section>
  )
}

function AddOliveTypeDialog({ open, onClose, onCreated }: {
  open: boolean
  onClose: () => void
  onCreated: (id: number) => void | Promise<void>
}) {
  const { t } = useTranslation(['bookings', 'common'])
  const dialogRef = useModalDialog(open, onClose)
  const [name, setName] = useState('')
  const [yieldValue, setYieldValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError(t('invalidOliveType'))
      return
    }
    const yieldText = yieldValue.trim()
    if (yieldText && (!/^\d+(\.\d{1,2})?$/.test(yieldText) || Number(yieldText) <= 0 || Number(yieldText) >= 100)) {
      setError(t('addOliveTypeYieldHint'))
      return
    }
    setBusy(true)
    setError('')
    try {
      const created = await createOliveType({
        nom_fr: trimmed,
        ...(yieldText ? { rendement_huile_pct: yieldText } : {}),
      })
      await onCreated(created.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:networkError'))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!open) {
      setName('')
      setYieldValue('')
      setError('')
      setBusy(false)
    }
  }, [open])

  return createPortal(
    <dialog ref={dialogRef} className="agents-dialog mills-dialog avail-olive-dialog"
      aria-labelledby="add-olive-type-title"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <form className="agents-dialog-body mills-dialog-body avail-olive-dialog-body" onSubmit={submit}>
        <div className="agents-dialog-head">
          <div className="agents-dialog-title">
            <span className="agents-dialog-badge" aria-hidden="true"><Icon name="leaf" /></span>
            <div>
              <h2 id="add-olive-type-title">{t('addOliveType')}</h2>
              <p>{t('addOliveTypeHelp')}</p>
            </div>
          </div>
          <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')}
            onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="avail-olive-dialog-fields">
          <label className="avail-field" htmlFor="new-olive-name">
            <span className="avail-field-label">{t('addOliveTypeName')}</span>
            <span className="avail-field-control">
              <Icon name="leaf" />
              <input id="new-olive-name" maxLength={80} value={name} autoComplete="off"
                onChange={event => setName(event.target.value)} />
            </span>
          </label>
          <label className="avail-field" htmlFor="new-olive-yield">
            <span className="avail-field-label">{t('addOliveTypeYield')}</span>
            <span className="avail-field-control">
              <Icon name="chart" />
              <input id="new-olive-yield" type="number" min="0.01" max="99.99" step="0.01"
                inputMode="decimal" value={yieldValue} placeholder="18"
                onChange={event => setYieldValue(event.target.value)} />
            </span>
          </label>
          <p className="field-hint">{t('addOliveTypeYieldHint')}</p>
          {error && <p role="alert" className="error">{error}</p>}
        </div>
        <div className="agents-dialog-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>
            {t('addOliveTypeCancel')}
          </button>
          <button type="submit" className="primary-button agents-save-button" disabled={busy}>
            <Icon name="plus" />
            <span>{busy ? t('addOliveTypeBusy') : t('addOliveTypeSave')}</span>
          </button>
        </div>
      </form>
    </dialog>,
    document.body,
  )
}
