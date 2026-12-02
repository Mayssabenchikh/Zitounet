import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { number, timeOfDay, tunisDayMinutes } from './format'
import type { Booking } from './types'
import { Icon } from './Visuals'

const DAY_START = 6 * 60
const DAY_END = 20 * 60
const PX_PER_MIN = 1.45
const EVENT_MIN_HEIGHT = 118

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export default function DayAgenda({ day, bookings, toolbar }: {
  day: string; bookings: Booking[]; toolbar?: ReactNode
}) {
  const { t, i18n } = useTranslation(['workspace', 'auth'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const hours = useMemo(() => {
    const list: number[] = []
    for (let minute = DAY_START; minute <= DAY_END; minute += 60) list.push(minute)
    return list
  }, [])
  const events = useMemo(() => bookings.map(booking => {
    const start = clamp(tunisDayMinutes(booking.debut_prevu), DAY_START, DAY_END - 15)
    const end = clamp(tunisDayMinutes(booking.fin_prevue), start + 20, DAY_END)
    return {
      booking,
      top: (start - DAY_START) * PX_PER_MIN,
      height: Math.max((end - start) * PX_PER_MIN, EVENT_MIN_HEIGHT),
    }
  }), [bookings])
  const height = (DAY_END - DAY_START) * PX_PER_MIN
  const dayLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(language === 'ar' ? 'ar-TN' : language === 'en' ? 'en-GB' : 'fr-TN', {
        weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Tunis',
      }).format(new Date(`${day}T12:00:00+01:00`))
    } catch { return day }
  }, [day, language])

  return <section className="day-agenda" aria-label={t('planning')}>
    <header className="day-agenda-head">
      <div className="day-agenda-heading">
        <span className="day-agenda-mark" aria-hidden="true"><Icon name="calendar" /></span>
        <div>
          <p className="eyebrow">{t('day')}</p>
          <h2>{dayLabel}</h2>
        </div>
      </div>
      {toolbar && <div className="day-agenda-toolbar">{toolbar}</div>}
    </header>
    {bookings.length === 0 ? <p className="empty-state day-agenda-empty">{t('auth:emptyBookings')}</p> : (
      <div className="day-agenda-scroll">
        <div className="day-agenda-board" style={{ ['--agenda-height' as string]: `${height}px` }}>
          <div className="day-agenda-hours" aria-hidden="true">
            {hours.map(minute => <div key={minute} className="day-agenda-hour"
              style={{ top: (minute - DAY_START) * PX_PER_MIN }}>
              {`${String(Math.floor(minute / 60)).padStart(2, '0')}:00`}
            </div>)}
          </div>
          <div className="day-agenda-grid">
            {hours.map(minute => <div key={minute} className="day-agenda-line"
              style={{ top: (minute - DAY_START) * PX_PER_MIN }} />)}
            {events.map(({ booking, top, height: blockHeight }) => (
              <article key={booking.id} className={`day-agenda-event status-border-${booking.statut}`}
                style={{ top, height: blockHeight }}>
                <div className="day-agenda-event-inner">
                  <div className="day-agenda-event-top">
                    <span className={`badge status-${booking.statut}`}>{booking.statut_libelle}</span>
                    <span className="day-agenda-time">
                      {timeOfDay(booking.debut_prevu, language)} – {timeOfDay(booking.fin_prevue, language)}
                    </span>
                  </div>
                  <strong>{booking.huilerie_nom}</strong>
                  <p>{booking.ligne_nom} · {number(Number(booking.quantite_estimee_kg), language)} kg</p>
                  <Link to={`/reservations/${booking.id}`}>{t('auth:bookingNumber', { id: number(booking.id, language) })}</Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    )}
  </section>
}
