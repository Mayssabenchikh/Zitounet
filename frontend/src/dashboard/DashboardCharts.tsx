import type { ReactNode } from 'react'
import { Doughnut, Pie, Bar, PolarArea } from 'react-chartjs-2'
import { useTranslation } from 'react-i18next'
import type { AppRole } from '../features/auth/access'
import type { Indicators, Statistics } from '../types'
import {
  barChartOptions,
  doughnutOptions,
  durationsChartData,
  occupationChartData,
  outagesChartData,
  pieOptions,
  polarOptions,
  statusChartData,
  volumeChartData,
  workloadChartData,
} from './charts'

function ChartCard({ title, accent, children }: { title: string; accent: string; children: ReactNode }) {
  return (
    <article className={`bi-chart-card accent-${accent}`}>
      <h3 className="bi-chart-title">{title}</h3>
      <div className="bi-chart-canvas">{children}</div>
    </article>
  )
}

export function DashboardCharts({
  role,
  stats,
  indicators,
}: {
  role: AppRole
  stats: Statistics
  indicators?: Indicators | null
}) {
  const { t } = useTranslation('workspace')
  const statusLabel = (key: string) => t(`statuses.${key}`, { defaultValue: key })
  const statusData = statusChartData(stats.par_statut, statusLabel)

  const volumeLabels = {
    reservations: t('chartLabelReservations'),
    operations: t('chartLabelOperations'),
    quantity: t('chartLabelQuantity'),
  }
  const workloadLabels = {
    pending: t('pendingCount'),
    confirmed: t('confirmedCount'),
    completed: t('completedCount'),
    mills: t('activeMillCount'),
  }
  const occupationLabels = {
    available: t('chartLabelAvailable'),
    reserved: t('chartLabelReserved'),
  }
  const durationLabels = {
    planned: t('chartLabelPlanned'),
    actual: t('chartLabelActual'),
  }
  const outageLabels = {
    count: t('chartLabelOutages'),
    downtime: t('chartLabelDowntime'),
    ongoing: t('chartLabelOngoing'),
  }

  const occupation = indicators ? occupationChartData(indicators.occupation, occupationLabels) : null
  const outages = indicators ? outagesChartData(indicators.pannes, outageLabels) : null

  return (
    <div className={`bi-chart-grid role-${role}`} role="region" aria-label={t('chartSectionLabel')}>
      <ChartCard title={t('chartStatusTitle')} accent="olive">
        <Doughnut data={statusData} options={doughnutOptions} />
      </ChartCard>

      {role === 'agent' ? (
        <ChartCard title={t('chartWorkloadTitle')} accent="ochre">
          <Bar data={workloadChartData(stats, workloadLabels)} options={barChartOptions} />
        </ChartCard>
      ) : (
        <ChartCard title={t('chartVolumeTitle')} accent="sky">
          <Bar data={volumeChartData(stats, volumeLabels)} options={barChartOptions} />
        </ChartCard>
      )}

      {(role === 'proprietaire' || role === 'admin') && occupation && (
        <ChartCard title={t('chartOccupationTitle')} accent="clay">
          <Pie data={occupation} options={pieOptions} />
        </ChartCard>
      )}

      {(role === 'proprietaire' || role === 'admin') && indicators && (
        <ChartCard title={t('chartDurationsTitle')} accent="moss">
          <Bar data={durationsChartData(indicators.durees, durationLabels)} options={barChartOptions} />
        </ChartCard>
      )}

      {role === 'admin' && outages && (
        <ChartCard title={t('chartOutagesTitle')} accent="sand">
          <PolarArea data={outages} options={polarOptions} />
        </ChartCard>
      )}
    </div>
  )
}
