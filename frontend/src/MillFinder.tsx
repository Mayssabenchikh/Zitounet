import { lazy, Suspense, useState, useEffect, useRef, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { findMills, getPublicMill } from './api'
import { number } from './format'
import AvailabilityPanel from './AvailabilityPanel'
import type { Mill, Recommendation, SearchFilters, SearchPoint, SlotSelection } from './types'
const MillMap = lazy(() => import('./MillMap'))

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
  const [selectedSlot, setSelectedSlot] = useState<SlotSelection | undefined>()
  const [params] = useSearchParams()
  const proposalMill = Number(params.get('huilerie'))
  const proposalQuantity = params.get('quantite') ?? ''
  const proposalStart = params.get('debut') ?? ''
  const validProposal = Number.isSafeInteger(proposalMill) && proposalMill > 0
    && /^\d+(\.\d{1,2})?$/.test(proposalQuantity) && Number(proposalQuantity) > 0
    && Number(proposalQuantity) <= 99999999.99 && Number.isFinite(Date.parse(proposalStart))
  const proposalKey = `${proposalMill}:${proposalQuantity}:${proposalStart}`
  const appliedProposal = useRef('')
  const proposal = useQuery({ queryKey: ['proposal-mill', proposalMill], enabled: validProposal,
    queryFn: ({ signal }) => getPublicMill(proposalMill, signal) })
  useEffect(() => {
    if (proposal.data && validProposal && appliedProposal.current !== proposalKey) {
      setSelected(proposal.data); setSelectedSlot({ quantity: proposalQuantity, start: proposalStart })
      appliedProposal.current = proposalKey
    }
  }, [proposal.data, validProposal, proposalKey, proposalQuantity, proposalStart])
  const mills = useQuery({
    queryKey: ['mills', filters, page, language],
    queryFn: ({ signal }) => findMills(filters, page, signal),
  })

  function selectMill(mill: Mill) { setSelectedSlot(undefined); setSelected(mill) }

  function selectRecommendation(item: Recommendation, quantity: string) {
    setSelectedSlot({ quantity, start: item.debut_prevu }); setSelected(item.huilerie)
  }

  function choosePoint(point: SearchPoint) {
    setLongitude(point.longitude.toFixed(6)); setLatitude(point.latitude.toFixed(6))
    setSelected(null); setError('')
  }

  function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setSelected(null)
    const lon = Number(longitude), lat = Number(latitude), distance = Number(radius)
    const hasPoint = longitude.trim() !== '' || latitude.trim() !== ''
    if (hasPoint && (!longitude.trim() || !latitude.trim() || !Number.isFinite(lon) || !Number.isFinite(lat)
      || Math.abs(lon) > 180 || Math.abs(lat) > 90)) { setError('invalidCoordinates'); return }
    if (!Number.isFinite(distance) || distance <= 0 || distance > 500) { setError('invalidRadius'); return }
    setFilters({ rayon_km: distance, ...(governorate.trim() ? { gouvernorat: governorate.trim() } : {}),
      ...(hasPoint ? { point: { longitude: lon, latitude: lat } } : {}) })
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
    setPage(1); setFilters({ rayon_km: 50 }); setSelected(null)
  }

  const draftPoint = latitude.trim() && longitude.trim() && Number.isFinite(Number(latitude))
    && Number.isFinite(Number(longitude)) && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180
    ? { latitude: Number(latitude), longitude: Number(longitude) } : null

  const searchPanel = (<section className="search-panel" aria-labelledby="search-title">
          <div className="panel-heading"><h2 id="search-title">{t('searchTitle')}</h2><span className="step-mark" aria-hidden="true">01</span></div>
          <form onSubmit={submit} noValidate>
            <label htmlFor="governorate">{t('governorate')}</label>
            <input id="governorate" value={governorate} maxLength={100} placeholder={t('governorateHint')}
              onChange={event => setGovernorate(event.target.value)} />
            <button type="button" className="location-button" disabled={locating} onClick={locate}>
              <span aria-hidden="true">⌖</span>{locating ? t('locating') : t(embedded ? 'landing:useLocation' : 'useLocation')}
            </button>
            <details className="geo-options" open={!embedded}><summary>{t('landing:coordinates')}</summary><div className="coordinate-fields">
              <div><label htmlFor="latitude">{t('latitude')}</label>
                <input id="latitude" type="number" step="any" min="-90" max="90" inputMode="decimal" dir="ltr"
                  value={latitude} onChange={event => setLatitude(event.target.value)} /></div>
              <div><label htmlFor="longitude">{t('longitude')}</label>
                <input id="longitude" type="number" step="any" min="-180" max="180" inputMode="decimal" dir="ltr"
                  value={longitude} onChange={event => setLongitude(event.target.value)} /></div>
            </div>
            <p className="field-hint">{t('coordinateHint')}</p></details>
            <label htmlFor="radius">{t('radius')}</label>
            <input id="radius" type="number" min="0.01" max="500" step="any" value={radius}
              onChange={event => setRadius(event.target.value)} />
            {error && <p role="alert" className="error">{t(error)}</p>}
            <div className="search-actions"><button className="primary-button">{t('search')}</button>
              <button type="button" className="text-button" onClick={reset}>{t('reset')}</button></div>
          </form>
          <p className="privacy-note">{t('locationPrivacy')}</p>
        </section>)
  const availability = (selected && <AvailabilityPanel key={`${selected.id}-${selectedSlot?.start ?? ''}`} mill={selected}
          initialSlot={selectedSlot} origin={filters.point} radius={filters.rayon_km}
          onSelect={selectRecommendation} onClose={() => setSelected(null)} />)
  const resultsPanel = (<section className="results-panel" aria-labelledby="results-title" aria-busy={mills.isFetching}>
          <div className="results-heading"><h2 id="results-title">{t('results')}</h2>
            {mills.data && <p aria-live="polite">{t('count', { amount: number(mills.data.count, language) })}</p>}</div>
          {mills.isPending && <p role="status" className="muted">{t('common:loading')}</p>}
          {mills.error && <div className="error" role="alert"><p>{mills.error.message || t('common:networkError')}</p>
            <button type="button" className="text-button" onClick={() => void mills.refetch()}>{t('common:retry')}</button></div>}
          {mills.data?.results.length === 0 && <div className="empty-state"><h3>{t('emptyTitle')}</h3><p>{t('emptyBody')}</p></div>}
          {(embedded ? [selected ?? mills.data?.results[0]].filter((item): item is Mill => !!item) : mills.data?.results ?? []).map(mill => <article key={mill.id} className={`mill-card ${selected?.id === mill.id ? 'selected' : ''}`}>
            {embedded && <figure className="mill-illustration"><img src="/assets/photos/huilerie-moderne-demo.webp" alt="" width="342" height="150" loading="lazy" /><figcaption>{t('landing:illustrationNotice')}</figcaption></figure>}
            <div className="card-meta"><span className="badge"><span className="status-dot" />{t('active')}</span>
              {mill.distance_km != null && <span className="distance">{t('distance', { amount: number(mill.distance_km, language) })}</span>}</div>
            <h3>{mill.nom}</h3>{/^\[(DÉMO|DEMO)\]/i.test(mill.nom) && <p className="demo-label">{t('landing:demoData')}</p>}<p className="address">{mill.adresse} · {mill.gouvernorat}</p>
            <div className="capacity-row"><strong>{t('capacity', { amount: number(mill.capacite_totale_kg_h, language) })}</strong>
              <span>{t('lines', { amount: number(mill.nombre_lignes_actives, language) })}</span></div>
            {(mill.latitude == null || mill.longitude == null) && <p className="field-hint">{t('noPosition')}</p>}
            <div className="card-bottom"><span>{t('availabilityUnknown')}</span>
              <Link to={`/huileries/${mill.id}`}>{t('portal:viewDetails')}</Link>
              <button type="button" onClick={() => selectMill(mill)}>{t('viewSlots')}<span aria-hidden="true" className="directional">→</span></button></div>
          </article>)}
          {embedded && mills.data && mills.data.results.length > 1 && <div className="mill-choices" aria-label={t('landing:chooseMill')}>{mills.data.results.map(item => <button key={item.id} type="button" aria-pressed={(selected ?? mills.data?.results[0])?.id === item.id} onClick={() => selectMill(item)}>{item.nom}</button>)}</div>}
          {mills.data && (mills.data.next || mills.data.previous) && <nav className="pagination" aria-label={t('results')}>
            <button type="button" disabled={!mills.data.previous || mills.isFetching} onClick={() => { setPage(value => value - 1); setSelected(null) }}>{t('common:previous')}</button>
            <span>{t('common:page', { page: number(page, language) })}</span>
            <button type="button" disabled={!mills.data.next || mills.isFetching} onClick={() => { setPage(value => value + 1); setSelected(null) }}>{t('common:next')}</button>
          </nav>}
        </section>)
  const mapPanel = (<Suspense fallback={<section className="map-panel"><p role="status" className="map-caption">{t('common:loading')}</p></section>}>
        <MillMap mills={selected && !mills.data?.results.some(mill => mill.id === selected.id)
          ? [...(mills.data?.results ?? []), selected] : mills.data?.results ?? []} origin={draftPoint} selected={selected}
          onPoint={choosePoint} onSelect={selectMill} />
      </Suspense>)
  if (embedded) return <div className="home-explorer">
    <div className="explorer-search">{searchPanel}</div><div className="explorer-map">{mapPanel}</div>
    <div className="explorer-results">{resultsPanel}</div>{selected && <div className="explorer-booking">{availability}</div>}
  </div>
  return <main className={`finder-page${workspace ? ' finder-workspace' : ''}`}>
    {validProposal && proposal.error && <p role="alert" className="error">{proposal.error.message}</p>}
    {workspace
      ? <header className="workspace-finder-heading"><p className="eyebrow">{t('eyebrow')}</p><h1>{t('heading')}</h1><p className="dashboard-intro">{t('intro')}</p></header>
      : <section className="hero"><div><p className="eyebrow">{t('eyebrow')}</p><h1>{t('heading')}</h1><p className="intro">{t('intro')}</p></div></section>}
    {params.get('alternatives') === '1' && <p className="search-purpose">{t('portal:recommendationsHelp')}</p>}
    <div className="workspace"><aside className="sidebar">{searchPanel}{availability}{resultsPanel}</aside>{mapPanel}</div>
  </main>
}
