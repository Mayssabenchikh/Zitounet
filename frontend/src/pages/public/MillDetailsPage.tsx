import { Suspense, lazy, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError, getPublicMill } from '../../api'
import { StatusPage } from '../../app/Access'
import AvailabilityPanel from '../../AvailabilityPanel'
import { number } from '../../format'
import type { SearchPoint } from '../../types'
const MillMap = lazy(() => import('../../MillMap'))

export default function MillDetailsPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [origin, setOrigin] = useState<SearchPoint | null>(null)
  const { t, i18n } = useTranslation(['mills', 'portal'])
  const valid = /^\d+$/.test(id ?? '') && Number.isSafeInteger(Number(id)) && Number(id) > 0
  const query = useQuery({ queryKey: ['public-mill', Number(id), i18n.resolvedLanguage], enabled: valid,
    queryFn: ({ signal }) => getPublicMill(Number(id), signal) })
  if (!valid || query.error instanceof ApiError && query.error.status === 404) return <StatusPage />
  const quantity = params.get('quantite') ?? ''
  const start = params.get('debut') ?? ''
  const slot = /^\d+(\.\d{1,2})?$/.test(quantity) && Number(quantity) > 0 && Number(quantity) <= 99999999.99
    && Number.isFinite(Date.parse(start)) ? { quantity, start } : undefined
  return <main className="public-mill-page"><Link to="/huileries">← {t('common:mapNav')}</Link>
    {query.isPending && <p role="status">{t('common:loading')}</p>}
    {query.error && <div className="error" role="alert"><p>{query.error.message}</p><button onClick={() => void query.refetch()}>{t('common:retry')}</button></div>}
    {query.data && <><header className="mill-detail-heading"><p className="premium-eyebrow">{t('portal:publicMill')}</p><h1>{query.data.nom}</h1><p>{query.data.adresse} · {query.data.gouvernorat}</p>
      <p>{t('capacity', { amount: number(query.data.capacite_totale_kg_h, i18n.resolvedLanguage ?? 'fr') })} · {t('availabilityUnknown')}</p>
      {query.data.telephone && <a href={`tel:${query.data.telephone.replace(/[^\d+]/g, '')}`}>{query.data.telephone}</a>}
      {/\[(DÉMO|DEMO)\]/i.test(query.data.nom) && <p className="demo-label">{t('landing:demoData')}</p>}</header>
      <div className="public-mill-grid"><AvailabilityPanel key={`${id}-${quantity}-${start}`} mill={query.data} initialSlot={slot}
        onBooked={booking => navigate(`/reservations/${booking.id}`)}
        radius={50} origin={origin ?? undefined} onClose={() => navigate('/huileries')} onSelect={(item, selectedQuantity) => navigate(`/huileries/${item.huilerie.id}?${new URLSearchParams({ quantite: selectedQuantity, debut: item.debut_prevu })}`)} />
        <Suspense fallback={<p role="status">{t('common:loading')}</p>}><MillMap mills={[query.data]} origin={origin} selected={query.data}
          onPoint={setOrigin} onSelect={() => document.querySelector<HTMLInputElement>('#quantity')?.focus()} /></Suspense></div></>}
  </main>
}
