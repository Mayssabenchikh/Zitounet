import { lazy, Suspense, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { findMills } from './api'
import { TUNISIA_GOVERNORATES } from './data/governorates'
import { number } from './format'
import {
  isInTunisia,
  TUNISIA_MAX_LATITUDE, TUNISIA_MAX_LONGITUDE,
  TUNISIA_MIN_LATITUDE, TUNISIA_MIN_LONGITUDE,
} from './geo'
import { Icon } from './Visuals'
import type { Mill, SearchFilters, SearchPoint } from './types'
const MillMap = lazy(() => import('./MillMap'))

function millHref(millId: number, filters: SearchFilters) {
  const qs = new URLSearchParams()
  if (filters.point) {
    qs.set('lat', String(filters.point.latitude))
    qs.set('lon', String(filters.point.longitude))
  }
  if (filters.rayon_km) qs.set('rayon', String(filters.rayon_km))
  const query = qs.toString()
  return `/huileries/${millId}${query ? `?${query}` : ''}`
}

export default function MillFinder({ embedded = false, workspace = false }: { embedded?: boolean; workspace?: boolean }) {
  const { t, i18n } = useTranslation(['mills', 'common', 'portal'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const [governorate, setGovernorate] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [radius, setRadius] = useState('50')
  const [filters, setFilters] = useState<SearchFilters>({ rayon_km: 50 })
  const [page, setPage] = useState(1)
  const [error, setError] = useState('')
  const [locating, setLocating] = useState(false)
  const [selected, setSelected] = useState<Mill | null>(null)
  const [params] = useSearchParams()
  const mills = useQuery({
    queryKey: ['mills', filters, page, language],
    queryFn: ({ signal }) => findMills(filters, page, signal),
  })

  function selectMill(mill: Mill) { setSelected(mill) }

  function clearSelection() { setSelected(null) }

  function choosePoint(point: SearchPoint) {
    if (!isInTunisia(point.latitude, point.longitude)) {
      setError('geoOutsideTunisia')
      return
    }
    setLongitude(point.longitude.toFixed(6)); setLatitude(point.latitude.toFixed(6))
    clearSelection(); setError('')
  }

  function submit(event: FormEvent) {
    event.preventDefault(); setError(''); clearSelection()
    const lon = Number(longitude), lat = Number(latitude), distance = Number(radius)
    const hasPoint = longitude.trim() !== '' || latitude.trim() !== ''
    if (hasPoint && (!longitude.trim() || !latitude.trim() || !Number.isFinite(lon) || !Number.isFinite(lat)
      || !isInTunisia(lat, lon))) { setError('invalidCoordinates'); return }
    if (!Number.isFinite(distance) || distance <= 0 || distance > 500) { setError('invalidRadius'); return }
    setFilters({
      rayon_km: distance,
      ...(governorate.trim() ? { gouvernorat: governorate.trim() } : {}),
      ...(hasPoint ? { point: { longitude: lon, latitude: lat } } : {}),
    })
    setPage(1)
  }

  function changeGovernorate(value: string) {
    setGovernorate(value)
    setError(''); clearSelection()
    setFilters(previous => {
      const next = { ...previous }
      if (value.trim()) next.gouvernorat = value.trim()
      else delete next.gouvernorat
      return next
    })
    setPage(1)
  }

  function locate() {
    setError('')
    if (!navigator.geolocation) { setError('geoUnavailable'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      position => { choosePoint(position.coords); setLocating(false) },
      reason => { setError(reason.code === 1 ? 'geoDenied' : 'geoUnavailable'); setLocating(false) },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 0 },
    )
  }

  function reset() {
    setGovernorate(''); setLatitude(''); setLongitude(''); setRadius('50'); setError('')
    setPage(1); setFilters({ rayon_km: 50 }); clearSelection()
  }

  const draftPoint = latitude.trim() && longitude.trim() && Number.isFinite(Number(latitude))
    && Number.isFinite(Number(longitude)) && isInTunisia(Number(latitude), Number(longitude))
    ? { latitude: Number(latitude), longitude: Number(longitude) } : null

  const mapMills = selected && !mills.data?.results.some(mill => mill.id === selected.id)
    ? [...(mills.data?.results ?? []), selected]
    : mills.data?.results ?? []

  const searchPanel = (
    <section className="search-panel" aria-labelledby="search-title">
      <div className="panel-heading">
        <h2 id="search-title">{t('searchTitle')}</h2>
        <span className="step-mark" aria-hidden="true">01</span>
      </div>
      <form onSubmit={submit} noValidate>
        <label htmlFor="governorate">{t('governorate')}</label>
        <select id="governorate" value={governorate} onChange={event => {
          if (embedded) setGovernorate(event.target.value)
          else changeGovernorate(event.target.value)
        }}>
          <option value="">{t('allGovernorates')}</option>
          {TUNISIA_GOVERNORATES.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <button type="button" className="location-button" disabled={locating} onClick={locate}>
          <Icon name="pin" />
          <span>{locating ? t('locating') : t(embedded ? 'landing:useLocation' : 'useLocation')}</span>
        </button>
        <details className="geo-options" open={embedded ? false : undefined}>
          <summary>{t('landing:coordinates')}</summary>
          <div className="coordinate-fields">
            <div>
              <label htmlFor="latitude">{t('latitude')}</label>
              <input id="latitude" type="number" step="any" min={TUNISIA_MIN_LATITUDE} max={TUNISIA_MAX_LATITUDE}
                inputMode="decimal" dir="ltr" value={latitude} onChange={event => setLatitude(event.target.value)} />
            </div>
            <div>
              <label htmlFor="longitude">{t('longitude')}</label>
              <input id="longitude" type="number" step="any" min={TUNISIA_MIN_LONGITUDE} max={TUNISIA_MAX_LONGITUDE}
                inputMode="decimal" dir="ltr" value={longitude} onChange={event => setLongitude(event.target.value)} />
            </div>
          </div>
          <p className="field-hint">{t('coordinateHint')}</p>
        </details>
        <label htmlFor="radius">{t('radius')}</label>
        <input id="radius" type="number" min="0.01" max="500" step="any" value={radius}
          onChange={event => setRadius(event.target.value)} />
        {error && <p role="alert" className="error">{t(error)}</p>}
        <div className="search-actions">
          <button className="primary-button" type="submit">
            <Icon name="search" /><span>{t('search')}</span>
          </button>
          <button type="button" className="finder-reset" onClick={reset}>{t('reset')}</button>
        </div>
      </form>
      <p className="privacy-note">{t('locationPrivacy')}</p>
    </section>
  )

  const listedMills = embedded
    ? [selected ?? mills.data?.results[0]].filter((item): item is Mill => !!item)
    : mills.data?.results ?? []

  const resultsPanel = (
    <section className="results-panel" aria-labelledby="results-title" aria-busy={mills.isFetching}>
      <div className="results-heading">
        <h2 id="results-title">{t('results')}</h2>
        {mills.data && <p aria-live="polite">{t('count', { amount: number(mills.data.count, language) })}</p>}
      </div>
      {mills.isPending && <p role="status" className="muted">{t('common:loading')}</p>}
      {mills.error && (
        <div className="error" role="alert">
          <p>{mills.error.message || t('common:networkError')}</p>
          <button type="button" className="text-button" onClick={() => void mills.refetch()}>{t('common:retry')}</button>
        </div>
      )}
      {mills.data?.results.length === 0 && (
        <div className="empty-state"><h3>{t('emptyTitle')}</h3><p>{t('emptyBody')}</p></div>
      )}
      <div className={embedded ? 'mill-card-stack' : 'mill-list'}>
        {listedMills.map(mill => {
          const active = selected?.id === mill.id
          const demo = /^\[(DÉMO|DEMO)\]/i.test(mill.nom)
          const href = millHref(mill.id, filters)
          return (
            <article key={mill.id} className={`mill-card${embedded ? '' : ' mill-card-compact'}${active ? ' selected' : ''}`}>
              {embedded && (
                <figure className="mill-illustration">
                  <img src="/assets/photos/huilerie-moderne-demo.webp" alt="" width="342" height="150" loading="lazy" />
                  <figcaption>{t('landing:illustrationNotice')}</figcaption>
                </figure>
              )}
              {embedded ? (
                <>
                  <div className="card-meta">
                    <span className="badge"><span className="status-dot" />{t('active')}</span>
                    {mill.distance_km != null && (
                      <span className="distance">{t('distance', { amount: number(mill.distance_km, language) })}</span>
                    )}
                  </div>
                  <h3>{mill.nom}</h3>
                  {demo && <p className="demo-label">{t('landing:demoData')}</p>}
                  <p className="address">{mill.adresse} · {mill.gouvernorat}</p>
                  <div className="capacity-row">
                    <strong>{t('capacity', { amount: number(mill.capacite_totale_kg_h, language) })}</strong>
                    <span>{t('lines', { amount: number(mill.nombre_lignes_actives, language) })}</span>
                  </div>
                  {(mill.latitude == null || mill.longitude == null) && <p className="field-hint">{t('noPosition')}</p>}
                  <div className="card-bottom">
                    <span>{t('availabilityUnknown')}</span>
                    <Link to={href}>
                      {t('portal:viewDetails')}<span aria-hidden="true" className="directional">→</span>
                    </Link>
                  </div>
                </>
              ) : (
                <>
                  <button type="button" className="mill-card-main" onClick={() => selectMill(mill)} aria-pressed={active}>
                    <span className="mill-avatar" aria-hidden="true"><Icon name="mill" /></span>
                    <span className="mill-card-copy">
                      <span className="mill-card-topline">
                        <h3 className="mill-card-name">{mill.nom}</h3>
                        {mill.distance_km != null && (
                          <span className="distance">{t('distance', { amount: number(mill.distance_km, language) })}</span>
                        )}
                      </span>
                      <span className="address">{mill.adresse} · {mill.gouvernorat}</span>
                      <span className="mill-card-stats">
                        <span className="badge"><span className="status-dot" />{t('active')}</span>
                        <span>{t('capacity', { amount: number(mill.capacite_totale_kg_h, language) })}</span>
                        <span>{t('lines', { amount: number(mill.nombre_lignes_actives, language) })}</span>
                        <span className="mill-card-slot-hint">{t('availabilityUnknown')}</span>
                      </span>
                      {demo && <span className="demo-label">{t('landing:demoData')}</span>}
                      {(mill.latitude == null || mill.longitude == null) && (
                        <span className="field-hint">{t('noPosition')}</span>
                      )}
                    </span>
                  </button>
                  <div className="mill-card-actions">
                    <Link to={href} className="mill-card-open">
                      <Icon name="calendar" />
                      <span>{t('portal:viewDetails')}</span>
                    </Link>
                  </div>
                </>
              )}
            </article>
          )
        })}
      </div>
      {embedded && mills.data && mills.data.results.length > 1 && (
        <div className="mill-choices" aria-label={t('landing:chooseMill')}>
          {mills.data.results.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={(selected ?? mills.data?.results[0])?.id === item.id}
              onClick={() => selectMill(item)}
            >
              {item.nom}
            </button>
          ))}
        </div>
      )}
      {mills.data && (mills.data.next || mills.data.previous) && (
        <nav className="pagination" aria-label={t('results')}>
          <button type="button" disabled={!mills.data.previous || mills.isFetching}
            onClick={() => { setPage(value => value - 1); clearSelection() }}>
            {t('common:previous')}
          </button>
          <span>{t('common:page', { page: number(page, language) })}</span>
          <button type="button" disabled={!mills.data.next || mills.isFetching}
            onClick={() => { setPage(value => value + 1); clearSelection() }}>
            {t('common:next')}
          </button>
        </nav>
      )}
    </section>
  )

  const mapPanel = (
    <Suspense fallback={<section className="map-panel"><p role="status" className="map-caption">{t('common:loading')}</p></section>}>
      <MillMap
        mills={mapMills}
        origin={draftPoint}
        selected={selected}
        fitResults={!embedded}
        detailHref={mill => millHref(mill.id, filters)}
        onPoint={choosePoint}
        onSelect={selectMill}
      />
    </Suspense>
  )

  if (embedded) {
    return (
      <div className="home-explorer">
        <div className="explorer-search">{searchPanel}</div>
        <div className="explorer-map">{mapPanel}</div>
        <div className="explorer-results">{resultsPanel}</div>
      </div>
    )
  }

  return (
    <main className={`finder-page finder-mapdesk${workspace ? ' finder-workspace' : ''}`}>
      {params.get('alternatives') === '1' && <p className="search-purpose">{t('portal:recommendationsHelp')}</p>}

      <form className="finder-toolbar" onSubmit={submit} noValidate aria-label={t('searchTitle')}>
        <div className="finder-toolbar-row">
          <div className="finder-toolbar-fields">
            <label className="finder-tool" htmlFor="governorate">
              <span className="finder-tool-label">{t('governorate')}</span>
              <select id="governorate" value={governorate} onChange={event => changeGovernorate(event.target.value)}>
                <option value="">{t('allGovernorates')}</option>
                {TUNISIA_GOVERNORATES.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label className="finder-tool finder-tool-radius" htmlFor="radius">
              <span className="finder-tool-label">{t('radiusShort')}</span>
              <input id="radius" type="number" min="0.01" max="500" step="any" value={radius}
                onChange={event => setRadius(event.target.value)} />
            </label>
            <label className="finder-tool finder-tool-coord" htmlFor="latitude">
              <span className="finder-tool-label">{t('latitude')}</span>
              <input id="latitude" type="number" step="any" min={TUNISIA_MIN_LATITUDE} max={TUNISIA_MAX_LATITUDE}
                inputMode="decimal" dir="ltr" value={latitude} onChange={event => setLatitude(event.target.value)} />
            </label>
            <label className="finder-tool finder-tool-coord" htmlFor="longitude">
              <span className="finder-tool-label">{t('longitude')}</span>
              <input id="longitude" type="number" step="any" min={TUNISIA_MIN_LONGITUDE} max={TUNISIA_MAX_LONGITUDE}
                inputMode="decimal" dir="ltr" value={longitude} onChange={event => setLongitude(event.target.value)} />
            </label>
          </div>

          <div className="finder-toolbar-actions">
            <button type="button" className="finder-tool-button" disabled={locating} onClick={locate}>
              <Icon name="pin" />
              <span>{locating ? t('locating') : t('useLocation')}</span>
            </button>
            <button className="primary-button finder-search-submit" type="submit">
              <Icon name="search" /><span>{t('search')}</span>
            </button>
            <button type="button" className="finder-reset" onClick={reset}>{t('reset')}</button>
          </div>
        </div>
        {error && <p role="alert" className="error finder-toolbar-error">{t(error)}</p>}
      </form>

      <div className="finder-mapdesk-stage">
        <aside className="finder-float-list" aria-label={t('results')}>
          {resultsPanel}
        </aside>
        <div className="finder-mapdesk-map">{mapPanel}</div>
      </div>
    </main>
  )
}
