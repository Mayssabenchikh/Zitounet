import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { findRecommendations } from './api'
import { date, number } from './format'
import type { Booking, Mill, Recommendation } from './types'
import { Icon } from './Visuals'

const PANNE_WAIT_MINUTES = 24 * 60

function recommendationStart(iso: string) {
  const soon = Date.now() + 5 * 60_000
  const stamp = Date.parse(iso)
  if (!Number.isFinite(stamp) || stamp > soon) return iso
  return new Date(soon).toISOString()
}

function waitLabel(minutes: number, t: (key: string, opts?: Record<string, unknown>) => string, language: string) {
  if (minutes <= 0) return null
  if (minutes < 60) return t('waitShort', { amount: number(minutes, language) })
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return t('waitHours', { hours: number(hours, language), minutes: number(rest, language) })
}

function RecommendationItem({
  item,
  quantity,
  start,
  featured,
}: {
  item: Recommendation
  quantity: string
  start: string
  featured?: boolean
}) {
  const { t, i18n } = useTranslation(['bookings', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const wait = waitLabel(item.attente_minutes, t, language)
  return (
    <li className={`recommendation-card${featured ? ' is-featured' : ''}`}>
      <div className="recommendation-card-top">
        <span className="recommendation-rank">{t('rank', { rank: number(item.rang, language) })}</span>
        <div className="recommendation-card-title">
          <h5>{item.huilerie.nom}</h5>
          {featured && <span className="recommendation-chip recommendation-chip-accent">{t('closestMill')}</span>}
        </div>
      </div>
      <div className="recommendation-chips" aria-label={t('recommendationsHelp')}>
        {item.huilerie.gouvernorat && (
          <span className="recommendation-chip"><Icon name="pin" />{item.huilerie.gouvernorat}</span>
        )}
        {item.huilerie.distance_km != null && (
          <span className="recommendation-chip">
            {t('distance', { amount: number(item.huilerie.distance_km, language) })}
          </span>
        )}
        <span className="recommendation-chip"><Icon name="oil" />{item.nom_ligne}</span>
      </div>
      <p className="recommendation-slot">
        <Icon name="calendar" />
        <span>
          {t('interval', {
            start: date(item.debut_prevu, language),
            end: date(item.fin_prevue, language),
          })}
          {wait ? ` · ${wait}` : ''}
        </span>
      </p>
      <p className={`recommendation-note${item.explication_ia ? ' is-ai' : ''}`}>
        {item.explication_ia
          ? <><span className="recommendation-ai-label">{t('aiSuggested')}</span>{item.explication_ia}</>
          : item.motif}
      </p>
      <Link
        className="primary-button recommendation-open"
        to={`/huileries/${item.huilerie.id}?${new URLSearchParams({
          quantite: quantity,
          debut: start,
        })}`}
      >
        <Icon name="mill" />
        <span>{t('openMill')}</span>
      </Link>
    </li>
  )
}

export function BookingBreakdownRecommendations({ booking }: { booking: Booking }) {
  const mill: Mill = {
    id: booking.huilerie_id,
    nom: booking.huilerie_nom,
    adresse: '',
    gouvernorat: '',
    telephone: '',
    statut: 'active',
    longitude: booking.huilerie_longitude ?? null,
    latitude: booking.huilerie_latitude ?? null,
    distance_km: null,
    capacite_totale_kg_h: 0,
    nombre_lignes_actives: 0,
  }
  return (
    <RecommendationsPanel
      mill={mill}
      quantity={booking.quantite_estimee_kg}
      start={recommendationStart(booking.debut_prevu)}
      wait={PANNE_WAIT_MINUTES}
      contexte="panne"
      titleKey="breakdownRecommendationsTitle"
      helpKey="breakdownRecommendationsHelp"
    />
  )
}

export default function RecommendationsPanel({
  mill,
  quantity,
  start,
  radius = 50,
  wait = 180,
  contexte = 'saturation',
  titleKey = 'recommendationsTitle',
  helpKey = 'recommendationsHelp',
}: {
  mill: Mill
  quantity: string
  start: string
  radius?: number
  wait?: number
  contexte?: 'saturation' | 'panne'
  titleKey?: string
  helpKey?: string
}) {
  const { t, i18n } = useTranslation(['bookings', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const canSearch = mill.longitude != null && mill.latitude != null
  const query = useQuery({
    queryKey: ['recommendations', mill.id, quantity, start, radius, wait, contexte, language],
    enabled: canSearch,
    queryFn: ({ signal }) => findRecommendations(
      mill.id,
      { longitude: mill.longitude!, latitude: mill.latitude! },
      quantity,
      start,
      radius,
      wait,
      signal,
      contexte,
    ),
  })

  return (
    <div className={`recommendations-compact${contexte === 'panne' ? ' is-panne' : ''}`} aria-live="polite">
      <div className="recommendations-head">
        <span className="recommendations-mark" aria-hidden="true">
          <Icon name={contexte === 'panne' ? 'pin' : 'mill'} />
        </span>
        <div>
          <h4>{t(titleKey)}</h4>
          <p className="field-hint">{t(!canSearch
            ? (contexte === 'panne' ? 'breakdownRecommendationsNoLocation' : 'recommendationsNoLocation')
            : helpKey)}</p>
        </div>
      </div>

      {!canSearch ? null : (
        <>
          {query.isFetching && <p role="status" className="field-hint recommendations-loading">{t('common:loading')}</p>}
          {query.error && <p role="alert" className="error">{query.error.message || t('common:networkError')}</p>}
          {query.data && (
            <>
              {query.data.resume_ia && <p className="recommendation-ai-resume">{query.data.resume_ia}</p>}
              {query.data.recommandations.length === 0 ? (
                <div className="recommendations-empty">
                  <p>{t('recommendationsEmpty')}</p>
                </div>
              ) : (
                <ul className="recommendation-list">
                  {query.data.recommandations.map((item, index) => (
                    <RecommendationItem
                      key={`${item.huilerie.id}-${item.ligne_id}-${item.debut_prevu}`}
                      item={item}
                      quantity={quantity}
                      start={start}
                      featured={contexte === 'panne' && index === 0}
                    />
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
