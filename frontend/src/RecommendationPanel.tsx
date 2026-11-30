import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { findRecommendations } from './api'
import { date, number } from './format'
import type { Mill, Recommendation, SearchPoint, SlotSelection } from './types'

interface Props {
  mill: Mill; slot: SlotSelection; origin?: SearchPoint; radius: number
  onSelect: (item: Recommendation, quantity: string) => void
}

export default function RecommendationPanel({ mill, slot, origin, radius, onSelect }: Props) {
  const { t, i18n } = useTranslation(['recommendations', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const point = origin ?? (mill.longitude != null && mill.latitude != null
    ? { longitude: mill.longitude, latitude: mill.latitude } : null)
  const [radiusInput, setRadiusInput] = useState(String(radius))
  const [waitInput, setWaitInput] = useState('180')
  const [search, setSearch] = useState({ radius, wait: 180 })
  const [invalid, setInvalid] = useState(false)
  const query = useQuery({
    queryKey: ['recommendations', mill.id, point, slot, search, language], enabled: point !== null,
    queryFn: ({ signal }) => findRecommendations(mill.id, point!, slot.quantity, slot.start,
      search.radius, search.wait, signal),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    const nextRadius = Number(radiusInput), nextWait = Number(waitInput)
    if (!Number.isFinite(nextRadius) || nextRadius <= 0 || nextRadius > 500
      || !Number.isInteger(nextWait) || nextWait < 0 || nextWait > 10080) { setInvalid(true); return }
    setInvalid(false)
    if (search.radius === nextRadius && search.wait === nextWait) void query.refetch()
    else setSearch({ radius: nextRadius, wait: nextWait })
  }

  return <section className="recommendations" aria-labelledby="recommendations-title" aria-busy={query.isFetching}>
    <h4 id="recommendations-title">{t('title')}</h4>
    <p className="field-hint">{t(origin ? 'originSearch' : point ? 'originMill' : 'needOrigin')}</p>
    {point && <>
      <form onSubmit={submit} noValidate>
        <label htmlFor="alternative-radius">{t('radius')}</label>
        <input id="alternative-radius" type="number" min="0.01" max="500" step="any"
          value={radiusInput} onChange={event => setRadiusInput(event.target.value)} />
        <label htmlFor="alternative-wait">{t('maxWait')}</label>
        <input id="alternative-wait" type="number" min="0" max="10080" step="1"
          value={waitInput} onChange={event => setWaitInput(event.target.value)} />
        {invalid && <p role="alert" className="error">{t('invalidFilters')}</p>}
        <button className="location-button" disabled={query.isFetching}>{t('search')}</button>
      </form>
      {query.isFetching && <p role="status">{t('common:loading')}</p>}
      {query.error && <div className="error" role="alert"><p>{query.error.message}</p>
        <button className="text-button" onClick={() => void query.refetch()}>{t('common:retry')}</button></div>}
      {query.data && <div aria-live="polite">
        {query.data.recommandations.length > 0 ? <>
          <p className="field-hint">{t('ranking')}</p>
          <ol className="recommendation-list">{query.data.recommandations.map(item => <li key={item.huilerie.id}>
            <article className="recommendation-card">
              <span className="badge">{t('rank', { amount: number(item.rang, language) })}</span>
              <h5>{item.huilerie.nom}</h5>
              <p>{t('distance', { amount: number(item.huilerie.distance_km!, language) })}</p>
              <p>{date(item.debut_prevu, language)} → {date(item.fin_prevue, language)}</p>
              <p>{t('duration', { amount: number(item.duree_minutes, language) })}</p>
              <p>{t('wait', { amount: number(item.attente_minutes, language) })}</p>
              <p>{item.motif}</p>
              <p className="field-hint">{t('formula', { quantity: number(Number(slot.quantity), language),
                capacity: number(item.capacite_kg_h, language), buffer: number(item.tampon_minutes, language) })}</p>
              <button type="button" className="primary-button" onClick={() => onSelect(item, slot.quantity)}>{t('view')}</button>
            </article>
          </li>)}</ol>
          <p className="field-hint">{t('checked', { date: date(query.data.verifie_le, language) })}</p>
        </> : <>
          <p>{t('empty')}</p>
          {query.data.suggestions.map(suggestion => <div key={suggestion.code}>
            {suggestion.code === 'increase_radius' && <button className="text-button" onClick={() => {
              setRadiusInput(String(suggestion.rayon_km!)); setSearch({ ...search, radius: suggestion.rayon_km! })
            }}>{t('widenRadius', { amount: number(suggestion.rayon_km!, language) })}</button>}
            {suggestion.code === 'increase_wait' && <button className="text-button" onClick={() => {
              setWaitInput(String(suggestion.attente_max_minutes!)); setSearch({ ...search, wait: suggestion.attente_max_minutes! })
            }}>{t('widenWait', { amount: number(suggestion.attente_max_minutes!, language) })}</button>}
            {suggestion.code === 'change_date' && <p className="field-hint">{t('changeDate')}</p>}
          </div>)}
        </>}
      </div>}
      <p className="privacy-note">{t('notReserved')}</p>
    </>}
  </section>
}
