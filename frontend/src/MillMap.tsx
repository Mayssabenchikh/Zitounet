import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { CircleMarker, MapContainer, Popup, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import { isInTunisia, TUNISIA_MAP_BOUNDS } from './geo'
import type { Mill, SearchPoint } from './types'

interface Props {
  mills: Mill[]; origin: SearchPoint | null; selected: Mill | null
  fitResults?: boolean
  chrome?: boolean
  detailHref?: (mill: Mill) => string
  onPoint: (point: SearchPoint) => void; onSelect: (mill: Mill) => void
}

function MapResize() {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer()
    const panel = container.closest('.map-panel, .map-panel-bare')
    const shell = container.closest('.mill-desk-map') ?? panel ?? container.parentElement
    const bento = container.closest('.mill-desk-bento')
    const desk = container.closest('main.public-mill-desk')
    let frame = 0
    let timer = 0
    const refresh = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false })
      })
    }
    const refreshSoon = () => {
      refresh()
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 120)
    }
    refreshSoon()
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => refreshSoon())
    if (shell) observer?.observe(shell)
    else observer?.observe(container)
    if (panel && panel !== shell) observer?.observe(panel)
    if (bento && bento !== shell) observer?.observe(bento)
    if (desk && desk !== bento && desk !== shell) observer?.observe(desk)
    window.addEventListener('resize', refreshSoon)
    window.addEventListener('orientationchange', refreshSoon)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      observer?.disconnect()
      window.removeEventListener('resize', refreshSoon)
      window.removeEventListener('orientationchange', refreshSoon)
    }
  }, [map])
  return null
}

function MapInteraction({
  origin, selected, mills, fitResults, onPoint,
}: Pick<Props, 'origin' | 'selected' | 'mills' | 'fitResults' | 'onPoint'>) {
  const map = useMap()
  useEffect(() => {
    map.attributionControl?.setPrefix('<a href="https://leafletjs.com">Leaflet</a>')
  }, [map])
  useMapEvents({
    click: event => {
      const latitude = event.latlng.lat
      const longitude = event.latlng.lng
      if (!isInTunisia(latitude, longitude)) return
      onPoint({ longitude, latitude })
    },
  })
  const millsKey = mills.map(mill => `${mill.id}:${mill.latitude}:${mill.longitude}`).join('|')
  useEffect(() => {
    if (selected?.latitude != null && selected.longitude != null) {
      map.setView([selected.latitude, selected.longitude], Math.max(map.getZoom(), 11))
      return
    }
    if (origin) {
      map.setView([origin.latitude, origin.longitude], 10)
      return
    }
    if (!fitResults) return
    const points = mills.filter(mill => mill.latitude != null && mill.longitude != null)
    if (points.length === 0) {
      map.setView([34.5, 9.5], 6)
      return
    }
    if (points.length === 1) {
      map.setView([points[0].latitude!, points[0].longitude!], 10)
      return
    }
    const bounds = points.reduce<[number, number, number, number]>((box, mill) => [
      Math.min(box[0], mill.latitude!),
      Math.min(box[1], mill.longitude!),
      Math.max(box[2], mill.latitude!),
      Math.max(box[3], mill.longitude!),
    ], [90, 180, -90, -180])
    map.fitBounds([[bounds[0], bounds[1]], [bounds[2], bounds[3]]], { padding: [48, 48], maxZoom: 11 })
  }, [map, origin?.longitude, origin?.latitude, selected?.id, selected?.longitude, selected?.latitude, mills, millsKey, fitResults])
  return null
}

function PopupContent({ children }: { children: ReactNode }) {
  const map = useMap()
  const { t } = useTranslation('common')
  return <div className="popup-content">
    <button type="button" className="popup-close" aria-label={t('close')}
      onClick={() => map.closePopup()}>×</button>
    {children}
  </div>
}

export default function MillMap({ mills, origin, selected, fitResults = false, chrome = true, detailHref, onPoint, onSelect }: Props) {
  const { t, i18n } = useTranslation(['mills', 'portal'])
  const [tileError, setTileError] = useState(false)
  const rtl = i18n.resolvedLanguage === 'ar'
  return <section className={`map-panel${chrome ? '' : ' map-panel-bare'}`} aria-label={t('mapLabel')}>
    {chrome && <div className="map-caption"><span className="status-dot" />{t('mapHint')}</div>}
    <MapContainer center={[34.5, 9.5]} zoom={6} zoomControl={false} className="mill-map"
      maxBounds={TUNISIA_MAP_BOUNDS} maxBoundsViscosity={1} minZoom={6}>
      <TileLayer
        url={import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
        attribution={`&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ${t('contributors')}`}
        eventHandlers={{ tileerror: () => setTileError(true), tileload: () => setTileError(false) }}
      />
      <ZoomControl key={i18n.resolvedLanguage} position={rtl ? 'topright' : 'topleft'}
        zoomInTitle={t('zoomIn')} zoomOutTitle={t('zoomOut')} />
      <MapResize />
      <MapInteraction origin={origin} selected={selected} mills={mills} fitResults={fitResults} onPoint={onPoint} />
      {origin && <CircleMarker center={[origin.latitude, origin.longitude]} radius={9} bubblingMouseEvents={false}
        pathOptions={{ color: '#fff', fillColor: '#3F4A24', fillOpacity: 1, weight: 3 }}>
        <Popup closeButton={false}><PopupContent><span dir={rtl ? 'rtl' : 'ltr'}>{t('searchPoint')}</span></PopupContent></Popup>
      </CircleMarker>}
      {mills.filter(mill => mill.latitude != null && mill.longitude != null).map(mill =>
        <CircleMarker key={mill.id} center={[mill.latitude!, mill.longitude!]}
          bubblingMouseEvents={false}
          radius={selected?.id === mill.id ? 14 : 10}
          pathOptions={{
            color: selected?.id === mill.id ? '#FEFAE0' : '#fff',
            fillColor: selected?.id === mill.id ? '#283618' : '#3F4A24',
            fillOpacity: 1,
            weight: selected?.id === mill.id ? 4 : 3,
          }}
          eventHandlers={{ click: () => onSelect(mill) }}>
          <Popup closeButton={false}><PopupContent><div className="map-popup" dir={rtl ? 'rtl' : 'ltr'}>
            <strong>{mill.nom}</strong>
            <span>{mill.adresse} · {mill.gouvernorat}</span>
            {detailHref ? (
              <Link to={detailHref(mill)}>{t('portal:viewDetails')}</Link>
            ) : (
              <button type="button" onClick={() => onSelect(mill)}>{t('portal:viewDetails')}</button>
            )}
          </div></PopupContent></Popup>
        </CircleMarker>)}
    </MapContainer>
    {tileError && <p className="map-warning" role="status">{t('tileError')}</p>}
    {chrome && (
      <div className="map-footer"><span>{t('distanceNote')}</span>
        <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">{t('reportMap')}</a>
      </div>
    )}
  </section>
}
