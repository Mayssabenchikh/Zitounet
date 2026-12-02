import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppRole } from '../features/auth/access'
import { date, isoToTunisInput, number, tunisInputToISO } from '../format'
import { Icon, type IconName } from '../Visuals'
import { getIndicators, type IndicatorFilters } from '../workspaceApi'
import { usePrivateQuery } from '../workspace'
import type { Indicators, Statistics } from '../types'
import { DashboardCharts } from './DashboardCharts'

type Tone = 'clay' | 'olive' | 'ochre' | 'sky' | 'moss' | 'sand'
type KpiItem = {
  key: string
  label: string
  value: number | null
  icon: IconName
  tone: Tone
}

function monthDates() {
  const month = isoToTunisInput(new Date().toISOString()).slice(0, 7)
  const [year, index] = month.split('-').map(Number)
  return [`${month}-01`, new Date(Date.UTC(year, index, 0)).toISOString().slice(0, 10)]
}

function KpiStrip({ items }: { items: KpiItem[] }) {
  const { t, i18n } = useTranslation(['workspace', 'insights'])
  const language = i18n.resolvedLanguage ?? 'fr'
  return (
    <dl className={`bi-kpi-strip cols-${Math.min(items.length, 4)}`} aria-label="KPI">
      {items.map(item => (
        <div className={`bi-kpi-card tone-${item.tone}`} key={item.key}>
          <span className="bi-kpi-glow" aria-hidden="true" />
          <dt>
            <span className="bi-kpi-icon"><Icon name={item.icon} /></span>
            {item.label}
          </dt>
          <dd>{item.value == null ? t('insights:notAvailable') : number(item.value, language)}</dd>
          <span className="bi-kpi-trend" aria-hidden="true" />
        </div>
      ))}
    </dl>
  )
}

function PeriodFilter({
  start,
  end,
  onStart,
  onEnd,
  onSubmit,
  invalid,
}: {
  start: string
  end: string
  onStart: (value: string) => void
  onEnd: (value: string) => void
  onSubmit: (event: FormEvent) => void
  invalid: boolean
}) {
  const { t } = useTranslation('insights')
  return (
    <form className="bi-period-filter" onSubmit={onSubmit} aria-label={t('filterTitle')}>
      <div>
        <label htmlFor="bi-indicators-start">{t('from')}</label>
        <input id="bi-indicators-start" type="date" required dir="ltr" value={start} onChange={e => onStart(e.target.value)} />
      </div>
      <div>
        <label htmlFor="bi-indicators-end">{t('through')}</label>
        <input id="bi-indicators-end" type="date" required dir="ltr" value={end} onChange={e => onEnd(e.target.value)} />
      </div>
      <button type="submit" className="primary-button">{t('apply')}</button>
      {invalid && <p role="alert" className="error">{t('invalidPeriod')}</p>}
    </form>
  )
}

function kpiItems(
  stats: Statistics,
  role: AppRole,
  indicators: Indicators | null | undefined,
  tWorkspace: (key: string) => string,
  tInsights: (key: string) => string,
): KpiItem[] {
  if (role === 'admin') {
    return [
      { key: 'reservations', label: tWorkspace('reservationCount'), value: stats.reservations, icon: 'clock', tone: 'clay' },
      { key: 'pending', label: tWorkspace('pendingCount'), value: stats.par_statut.en_attente ?? 0, icon: 'bell', tone: 'ochre' },
      { key: 'confirmed', label: tWorkspace('confirmedCount'), value: stats.par_statut.confirmee ?? 0, icon: 'check', tone: 'olive' },
      { key: 'completed', label: tWorkspace('completedCount'), value: stats.operations_terminees, icon: 'oil', tone: 'moss' },
      { key: 'quantity', label: tWorkspace('processedQuantity'), value: Number(stats.quantite_traitee_kg) || 0, icon: 'chart', tone: 'sky' },
      { key: 'mills', label: tWorkspace('activeMillCount'), value: stats.huileries_actives_accessibles, icon: 'mill', tone: 'sand' },
      {
        key: 'occupancy',
        label: tInsights('occupancy'),
        value: indicators?.occupation.accessible ? indicators.occupation.taux_pct : null,
        icon: 'calendar',
        tone: 'olive',
      },
      {
        key: 'outages',
        label: tInsights('breakdowns'),
        value: indicators?.pannes.accessible ? indicators.pannes.nombre : null,
        icon: 'wrench',
        tone: 'clay',
      },
    ]
  }

  if (role === 'proprietaire') {
    return [
      { key: 'pending', label: tWorkspace('pendingCount'), value: stats.par_statut.en_attente ?? 0, icon: 'bell', tone: 'ochre' },
      { key: 'confirmed', label: tWorkspace('confirmedCount'), value: stats.par_statut.confirmee ?? 0, icon: 'check', tone: 'olive' },
      { key: 'completed', label: tWorkspace('completedCount'), value: stats.operations_terminees, icon: 'oil', tone: 'clay' },
      { key: 'mills', label: tWorkspace('activeMillCount'), value: stats.huileries_actives_accessibles, icon: 'mill', tone: 'sky' },
      {
        key: 'occupancy',
        label: tInsights('occupancy'),
        value: indicators?.occupation.accessible ? indicators.occupation.taux_pct : null,
        icon: 'calendar',
        tone: 'moss',
      },
      {
        key: 'plannedMean',
        label: tInsights('plannedMean'),
        value: indicators?.durees.prevues_moyenne_minutes ?? null,
        icon: 'clock',
        tone: 'sand',
      },
      {
        key: 'actualMean',
        label: tInsights('actualMean'),
        value: indicators?.durees.reelles_moyenne_minutes ?? null,
        icon: 'chart',
        tone: 'sky',
      },
      {
        key: 'quantity',
        label: tWorkspace('processedQuantity'),
        value: Number(stats.quantite_traitee_kg) || 0,
        icon: 'leaf',
        tone: 'olive',
      },
    ]
  }

  return [
    { key: 'pending', label: tWorkspace('pendingCount'), value: stats.par_statut.en_attente ?? 0, icon: 'bell', tone: 'ochre' },
    { key: 'confirmed', label: tWorkspace('confirmedCount'), value: stats.par_statut.confirmee ?? 0, icon: 'check', tone: 'olive' },
    { key: 'completed', label: tWorkspace('completedCount'), value: stats.operations_terminees, icon: 'oil', tone: 'clay' },
    { key: 'mills', label: tWorkspace('activeMillCount'), value: stats.huileries_actives_accessibles, icon: 'mill', tone: 'sky' },
  ]
}

export function RoleDashboard({
  role,
  stats,
  children,
}: {
  role: AppRole
  stats: Statistics
  children?: ReactNode
}) {
  const { t, i18n } = useTranslation(['workspace', 'insights', 'portal'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const needsIndicators = role === 'proprietaire' || role === 'admin'
  const [initial] = useState(monthDates)
  const [start, setStart] = useState(initial[0])
  const [end, setEnd] = useState(initial[1])
  const [filters, setFilters] = useState<IndicatorFilters>({})
  const [invalid, setInvalid] = useState(false)

  const indicatorsQuery = usePrivateQuery(
    ['indicators', filters],
    signal => getIndicators(filters, signal),
    needsIndicators,
  )
  const indicators = needsIndicators ? indicatorsQuery.data ?? null : null

  function submitPeriod(event: FormEvent) {
    event.preventDefault()
    setInvalid(false)
    try {
      const next = new Date(Date.parse(`${end}T12:00:00Z`) + 86400000).toISOString().slice(0, 10)
      const debut = tunisInputToISO(`${start}T00:00`)
      const fin = tunisInputToISO(`${next}T00:00`)
      const length = Date.parse(fin) - Date.parse(debut)
      if (length <= 0 || length > 366 * 86400000) throw new Error()
      setFilters({ debut, fin })
    } catch {
      setInvalid(true)
    }
  }

  return (
    <div className={`bi-dashboard role-${role}`}>
      <section className="bi-metrics" aria-labelledby={needsIndicators ? 'bi-period-heading' : 'bi-kpi-heading'}>
        {needsIndicators ? (
          <div className="bi-period-head">
            <h2 id="bi-period-heading">{t('insights:title')}</h2>
            {indicators && (
              <p className="bi-period-meta">
                {t('insights:period', {
                  start: date(indicators.periode.debut, language),
                  end: date(indicators.periode.fin, language),
                })}
              </p>
            )}
          </div>
        ) : (
          <h2 id="bi-kpi-heading" className="bi-metrics-title">{t('portal:overview')}</h2>
        )}
        {needsIndicators && (
          <PeriodFilter
            start={start}
            end={end}
            onStart={setStart}
            onEnd={setEnd}
            onSubmit={submitPeriod}
            invalid={invalid}
          />
        )}
        <KpiStrip items={kpiItems(stats, role, indicators, key => t(key), key => t(`insights:${key}`))} />
      </section>

      <DashboardCharts role={role} stats={stats} indicators={indicators} />
      {children}
    </div>
  )
}
