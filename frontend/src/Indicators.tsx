import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { date, isoToTunisInput, number, tunisInputToISO } from './format'
import { getIndicators, type IndicatorFilters } from './workspaceApi'
import { QueryState, usePrivateQuery } from './workspace'

function monthDates() {
  const month = isoToTunisInput(new Date().toISOString()).slice(0, 7)
  const [year, index] = month.split('-').map(Number)
  return [`${month}-01`, new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10)]
}

export function IndicatorsPanel({ hideWhenEmpty = false, allowDemo = true, heading }: { hideWhenEmpty?: boolean; allowDemo?: boolean; heading?: string }) {
  const { t, i18n } = useTranslation('insights')
  const language = i18n.resolvedLanguage ?? 'fr'
  const [initial] = useState(monthDates)
  const [start, setStart] = useState(initial[0])
  const [end, setEnd] = useState(initial[1])
  const [includeDemo, setIncludeDemo] = useState(false)
  const [filters, setFilters] = useState<IndicatorFilters>({})
  const [invalid, setInvalid] = useState(false)
  const query = usePrivateQuery(['indicators', filters], signal => getIndicators(filters, signal))
  const data = query.data
  if (hideWhenEmpty && data && data.reservations === 0 && data.operations_terminees === 0) return null
  function submit(event: FormEvent) {
    event.preventDefault(); setInvalid(false)
    try {
      const next = new Date(Date.parse(`${end}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
      const debut = tunisInputToISO(`${start}T00:00`), fin = tunisInputToISO(`${next}T00:00`)
      const length = Date.parse(fin) - Date.parse(debut)
      if (length <= 0 || length > 366 * 86400000) throw new Error()
      setFilters({ debut, fin, inclure_fictives: String(includeDemo) })
    } catch { setInvalid(true) }
  }
  const format = (value: number | null | undefined) => value == null ? t('notAvailable') : number(value, language)
  return <section aria-labelledby="indicators-heading"><h2 id="indicators-heading">{heading ?? t('title')}</h2>
    <form className="filter-form" onSubmit={submit} aria-label={t('filterTitle')}>
      <div><label htmlFor="indicators-start">{t('from')}</label><input type="date" id="indicators-start" required dir="ltr" value={start} onChange={e => setStart(e.target.value)} /></div>
      <div><label htmlFor="indicators-end">{t('through')}</label><input type="date" id="indicators-end" required dir="ltr" value={end} onChange={e => setEnd(e.target.value)} /></div>
      {allowDemo && <div className="checkbox-field"><input type="checkbox" id="indicators-demo" checked={includeDemo} onChange={e => setIncludeDemo(e.target.checked)} />
        <label htmlFor="indicators-demo">{t('includeDemo')}</label></div>}
      <button type="submit" className="primary-button">{t('apply')}</button>
    </form>{invalid && <p role="alert" className="error">{t('invalidPeriod')}</p>}
    <QueryState query={query}>{data && <>
      <p>{t('period', { start: date(data.periode.debut, language), end: date(data.periode.fin, language) })}</p>
      {data.inclure_fictives && <p className="badge">{t('demoIncluded')}</p>}
      <p className="field-hint">{t('provenance', { reservations: format(data.provenance?.reservations_non_verifiees), operations: format(data.provenance?.operations_non_verifiees) })}</p>
      <dl className="statistics-grid">
        {[
          ['reservations', data.reservations], ['confirmed', data.par_statut.confirmee ?? 0], ['cancelled', data.par_statut.annulee ?? 0],
          ['completed', data.operations_terminees], ['quantity', Number(data.quantite_traitee_kg)],
          ['plannedMean', data.durees.prevues_moyenne_minutes], ['actualMean', data.durees.reelles_moyenne_minutes],
          ['occupancy', data.occupation.accessible ? data.occupation.taux_pct : null],
          ['breakdowns', data.pannes.accessible ? data.pannes.nombre : null],
          ['downtime', data.pannes.accessible ? data.pannes.minutes_indisponibles : null],
        ].map(([label, value]) => <div className="statistic-card" key={String(label)}><dt>{t(String(label))}</dt><dd>{format(value as number | null)}</dd></div>)}
      </dl>
      <p className="field-hint">{t('completionScope')}</p><p className="field-hint">{t('occupancyHelp')}</p>
      {data.occupation.accessible && <p>{t('capacity', { reserved: format(data.occupation.minutes_reservees), available: format(data.occupation.minutes_disponibles) })}</p>}
      {!data.occupation.accessible && <p>{t('managementOnly')}</p>}
      <p className="field-hint">{t('downtimeHelp')}</p>
    </>}</QueryState>
  </section>
}
