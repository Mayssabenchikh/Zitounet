import { Suspense, lazy, useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, getPublicMill } from '../../api'
import { StatusPage } from '../../app/Access'
import AvailabilityPanel from '../../AvailabilityPanel'
import { number } from '../../format'
import { Icon } from '../../Visuals'
import type { SearchPoint } from '../../types'
const MillMap = lazy(() => import('../../MillMap'))

function readOrigin(params: URLSearchParams): SearchPoint | null {
  const latRaw = params.get('lat')
  const lonRaw = params.get('lon')
  if (latRaw == null || lonRaw == null || latRaw.trim() === '' || lonRaw.trim() === '') return null
  const latitude = Number(latRaw)
  const longitude = Number(lonRaw)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

export default function MillDetailsPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const paramOrigin = readOrigin(params)
  const [mapOrigin, setMapOrigin] = useState<SearchPoint | null>(null)
  const { t, i18n } = useTranslation(['mills', 'portal', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const valid = /^\d+$/.test(id ?? '') && Number.isSafeInteger(Number(id)) && Number(id) > 0
  const query = useQuery({
    queryKey: ['public-mill', Number(id), i18n.resolvedLanguage],
    enabled: valid,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => getPublicMill(Number(id), signal),
  })

  useEffect(() => { setMapOrigin(null) }, [id, paramOrigin?.latitude, paramOrigin?.longitude])

  if (!valid || query.error instanceof ApiError && query.error.status === 404) return <StatusPage />
  const quantity = params.get('quantite') ?? ''
  const start = params.get('debut') ?? ''
  const slot = /^\d+(\.\d{1,2})?$/.test(quantity) && Number(quantity) > 0 && Number(quantity) <= 99999999.99
    && Number.isFinite(Date.parse(start)) ? { quantity, start } : undefined
  const mill = query.data
  const origin = mapOrigin ?? paramOrigin

  return (
    <main className="public-mill-page public-mill-desk">
      {query.isPending && <p role="status">{t('common:loading')}</p>}
      {query.error && (
        <div className="error" role="alert">
          <p>{query.error.message}</p>
          <button type="button" onClick={() => void query.refetch()}>{t('common:retry')}</button>
        </div>
      )}

      {mill && (
        <>
          <header className="mill-desk-bar">
            <Link to="/huileries" className="public-mill-back">
              <Icon name="back" />
              <span>{t('common:mapNav')}</span>
            </Link>
            <div className="mill-desk-hero">
              <div className="mill-desk-identity">
                <span className="mill-detail-mark" aria-hidden="true"><Icon name="mill" /></span>
                <div className="mill-desk-copy">
                  <h1>{mill.nom}</h1>
                  <p className="mill-detail-location">
                    <Icon name="pin" />
                    <span>{mill.adresse} · {mill.gouvernorat}</span>
                  </p>
                </div>
              </div>
              <ul className="mill-desk-meta" aria-label={t('portal:publicMill')}>
                <li className="mill-desk-meta-item">
                  <span className="mill-desk-meta-icon" aria-hidden="true"><Icon name="oil" /></span>
                  <span className="mill-desk-meta-copy">
                    <span className="mill-desk-meta-label">{t('deskMetaCapacity')}</span>
                    <strong className="mill-desk-meta-value">{t('capacity', { amount: number(mill.capacite_totale_kg_h, language) })}</strong>
                  </span>
                </li>
                <li className="mill-desk-meta-item">
                  <span className="mill-desk-meta-icon" aria-hidden="true"><Icon name="settings" /></span>
                  <span className="mill-desk-meta-copy">
                    <span className="mill-desk-meta-label">{t('deskMetaLines')}</span>
                    <strong className="mill-desk-meta-value">{number(mill.nombre_lignes_actives, language)}</strong>
                  </span>
                </li>
                <li className="mill-desk-meta-item mill-desk-meta-ok">
                  <span className="mill-desk-meta-icon" aria-hidden="true"><Icon name="check" /></span>
                  <span className="mill-desk-meta-copy">
                    <span className="mill-desk-meta-label">{t('deskMetaStatus')}</span>
                    <strong className="mill-desk-meta-value">{t('active')}</strong>
                  </span>
                </li>
                {mill.telephone && (
                  <li className="mill-desk-meta-item mill-desk-meta-phone">
                    <a href={`tel:${mill.telephone.replace(/[^\d+]/g, '')}`}>
                      <span className="mill-desk-meta-icon" aria-hidden="true"><Icon name="phone" /></span>
                      <span className="mill-desk-meta-copy">
                        <span className="mill-desk-meta-label">{t('deskMetaPhone')}</span>
                        <strong className="mill-desk-meta-value" dir="ltr">{mill.telephone}</strong>
                      </span>
                    </a>
                  </li>
                )}
              </ul>
            </div>
          </header>

          {/\[(DÉMO|DEMO)\]/i.test(mill.nom) && <p className="demo-label">{t('landing:demoData')}</p>}

          <div className="mill-desk-bento" id="mill-slots">
            <div className="mill-desk-main">
              <AvailabilityPanel
                key={`${id}-${quantity}-${start}`}
                mill={mill}
                initialSlot={slot}
                embedded
                onClose={() => navigate('/huileries')}
              />
            </div>
            <aside className="mill-desk-map">
              <Suspense fallback={<p role="status" className="mill-desk-map-loading">{t('common:loading')}</p>}>
                <MillMap
                  mills={[mill]}
                  origin={origin}
                  selected={mill}
                  fitResults
                  chrome={false}
                  onPoint={setMapOrigin}
                  onSelect={() => document.querySelector<HTMLInputElement>('#quantity')?.focus()}
                />
              </Suspense>
              <p className="mill-desk-map-foot">
                <Icon name="pin" />
                <span>{t('deskMapLocation', { place: mill.gouvernorat })}</span>
              </p>
            </aside>
          </div>
        </>
      )}
    </main>
  )
}
