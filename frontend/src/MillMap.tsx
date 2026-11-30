import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CircleMarker, MapContainer, Popup, TileLayer, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import type { Mill, SearchPoint } from './types'

interface Props {
  mills: Mill[]; origin: SearchPoint | null; selected: Mill | null
  onPoint: (point: SearchPoint) => void; onSelect: (mill: Mill) => void
}

function MapInteraction({ origin, selected, onPoint }: Pick<Props, 'origin' | 'selected' | 'onPoint'>) {
  const map = useMap()
  useEffect(() => {
    map.attributionControl?.setPrefix('<a href="https://leafletjs.com">Leaflet</a>')
  }, [map])
  useMapEvents({ click: event => onPoint({ longitude: event.latlng.lng, latitude: event.latlng.lat }) })
  useEffect(() => {
    if (selected?.latitude != null && selected.longitude != null) {
      map.setView([selected.latitude, selected.longitude], 12)
    } else if (origin) {
      map.setView([origin.latitude, origin.longitude], 10)
    }
  }, [map, origin?.longitude, origin?.latitude, selected?.id, selected?.longitude, selected?.latitude])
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

export default function MillMap({ mills, origin, selected, onPoint, onSelect }: Props) {
  const { t, i18n } = useTranslation('mills')
  const [tileError, setTileError] = useState(false)
  const rtl = i18n.resolvedLanguage === 'ar'
  return <section className="map-panel" aria-label={t('mapLabel')}>
    <div className="map-caption"><span className="status-dot" />{t('mapHint')}</div>
    <MapContainer center={[34.5, 9.5]} zoom={6} zoomControl={false} className="mill-map">
      <TileLayer
        url={import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'}
        attribution={`&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ${t('contributors')}`}
        eventHandlers={{ tileerror: () => setTileError(true), tileload: () => setTileError(false) }}
      />
      <ZoomControl key={i18n.resolvedLanguage} position={rtl ? 'topright' : 'topleft'}
        zoomInTitle={t('zoomIn')} zoomOutTitle={t('zoomOut')} />
      <MapInteraction origin={origin} selected={selected} onPoint={onPoint} />
      {origin && <CircleMarker center={[origin.latitude, origin.longitude]} radius={8} bubblingMouseEvents={false}
        pathOptions={{ color: '#fff', fillColor: '#BC6C25', fillOpacity: 1, weight: 3 }}>
        <Popup closeButton={false}><PopupContent><span dir={rtl ? 'rtl' : 'ltr'}>{t('searchPoint')}</span></PopupContent></Popup>
      </CircleMarker>}
      {mills.filter(mill => mill.latitude != null && mill.longitude != null).map(mill =>
        <CircleMarker key={mill.id} center={[mill.latitude!, mill.longitude!]}
          bubblingMouseEvents={false}
          radius={selected?.id === mill.id ? 12 : 8}
          pathOptions={{ color: '#FEFAE0', fillColor: '#606C38', fillOpacity: 1, weight: 3 }}
          eventHandlers={{ click: () => onSelect(mill) }}>
          <Popup closeButton={false}><PopupContent><div className="map-popup" dir={rtl ? 'rtl' : 'ltr'}>
            <strong>{mill.nom}</strong><span>{mill.adresse}</span>
            <button type="button" onClick={() => onSelect(mill)}>{t('viewSlots')}</button>
          </div></PopupContent></Popup>
        </CircleMarker>)}
    </MapContainer>
    {tileError && <p className="map-warning" role="status">{t('tileError')}</p>}
    <div className="map-footer"><span>{t('distanceNote')}</span>
      <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">{t('reportMap')}</a>
    </div>
  </section>
}
