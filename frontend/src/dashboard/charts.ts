import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  PolarAreaController,
  RadialLinearScale,
  Tooltip,
} from 'chart.js'
import type { ChartData, ChartOptions } from 'chart.js'
import type { Indicators, Statistics } from '../types'

ChartJS.register(
  ArcElement,
  BarElement,
  CategoryScale,
  LinearScale,
  PolarAreaController,
  RadialLinearScale,
  Tooltip,
  Legend,
)

export const BI_PALETTE = {
  olive: '#75834A',
  oliveSoft: '#A8B18A',
  oliveDeep: '#515E32',
  oliveDark: '#3F4A24',
  ochre: '#B69A52',
  clay: '#8F7840',
  claySoft: '#C4B07A',
  sky: '#6B7D6A',
  skySoft: '#8FA08E',
  cream: '#EEF1E7',
  muted: '#777D6B',
  ink: '#25291F',
  gold: '#B69A52',
} as const

const STATUS_COLORS: Record<string, string> = {
  en_attente: BI_PALETTE.ochre,
  confirmee: BI_PALETTE.olive,
  refusee: BI_PALETTE.clay,
  annulee: BI_PALETTE.muted,
  expiree: '#9A9F8E',
  a_replanifier: BI_PALETTE.sky,
  en_retard: BI_PALETTE.claySoft,
  brouillon: BI_PALETTE.cream,
  terminee: BI_PALETTE.oliveSoft,
}

const CHART_COLORS = [
  BI_PALETTE.olive,
  BI_PALETTE.ochre,
  BI_PALETTE.oliveDeep,
  BI_PALETTE.sky,
  BI_PALETTE.oliveSoft,
  BI_PALETTE.claySoft,
  BI_PALETTE.skySoft,
]

const legendLabels = {
  boxWidth: 12,
  boxHeight: 12,
  padding: 14,
  color: BI_PALETTE.ink,
  font: { size: 12, family: 'Manrope, system-ui, sans-serif' },
}

const tooltipStyle = {
  backgroundColor: '#3F4A24',
  titleFont: { size: 12 },
  bodyFont: { size: 12 },
  padding: 10,
  cornerRadius: 8,
}

export const doughnutOptions: ChartOptions<'doughnut'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: legendLabels }, tooltip: tooltipStyle },
}

export const pieOptions: ChartOptions<'pie'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: legendLabels }, tooltip: tooltipStyle },
}

export const polarOptions: ChartOptions<'polarArea'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { legend: { position: 'bottom', labels: legendLabels }, tooltip: tooltipStyle },
}

export const barChartOptions: ChartOptions<'bar'> = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: tooltipStyle,
  },
  scales: {
    x: {
      grid: { display: false },
      ticks: { color: BI_PALETTE.muted, font: { size: 11 } },
    },
    y: {
      beginAtZero: true,
      grid: { color: '#E8EADF88' },
      ticks: { color: BI_PALETTE.muted, font: { size: 11 }, precision: 0 },
    },
  },
}

export function statusChartData(
  parStatut: Record<string, number>,
  labelOf: (key: string) => string,
): ChartData<'doughnut'> {
  const entries = Object.entries(parStatut).filter(([, value]) => value > 0)
  const keys = entries.length ? entries.map(([key]) => key) : ['en_attente']
  const values = entries.length ? entries.map(([, value]) => value) : [0]
  return {
    labels: keys.map(labelOf),
    datasets: [{
      data: values,
      backgroundColor: keys.map((key, index) => STATUS_COLORS[key] ?? CHART_COLORS[index % CHART_COLORS.length]),
      borderWidth: 0,
      hoverOffset: 6,
    }],
  }
}

export function volumeChartData(
  stats: Statistics,
  labels: { reservations: string; operations: string; quantity: string },
): ChartData<'bar'> {
  return {
    labels: [labels.reservations, labels.operations, labels.quantity],
    datasets: [{
      data: [stats.reservations, stats.operations_terminees, Number(stats.quantite_traitee_kg) || 0],
      backgroundColor: [BI_PALETTE.olive, BI_PALETTE.ochre, BI_PALETTE.sky],
      borderRadius: 8,
      maxBarThickness: 48,
    }],
  }
}

export function workloadChartData(
  stats: Statistics,
  labels: { pending: string; confirmed: string; completed: string; mills: string },
): ChartData<'bar'> {
  return {
    labels: [labels.pending, labels.confirmed, labels.completed, labels.mills],
    datasets: [{
      data: [
        stats.par_statut.en_attente ?? 0,
        stats.par_statut.confirmee ?? 0,
        stats.operations_terminees,
        stats.huileries_actives_accessibles,
      ],
      backgroundColor: [BI_PALETTE.ochre, BI_PALETTE.olive, BI_PALETTE.clay, BI_PALETTE.sky],
      borderRadius: 8,
      maxBarThickness: 48,
    }],
  }
}

export function occupationChartData(
  occupation: Indicators['occupation'],
  labels: { available: string; reserved: string },
): ChartData<'pie'> | null {
  if (!occupation.accessible) return null
  return {
    labels: [labels.available, labels.reserved],
    datasets: [{
      data: [occupation.minutes_disponibles, occupation.minutes_reservees],
      backgroundColor: [BI_PALETTE.oliveSoft, BI_PALETTE.ochre],
      borderWidth: 0,
    }],
  }
}

export function durationsChartData(
  durees: Indicators['durees'],
  labels: { planned: string; actual: string },
): ChartData<'bar'> {
  return {
    labels: [labels.planned, labels.actual],
    datasets: [{
      data: [durees.prevues_total_minutes ?? 0, durees.reelles_total_minutes ?? 0],
      backgroundColor: [BI_PALETTE.sky, BI_PALETTE.clay],
      borderRadius: 8,
      maxBarThickness: 56,
    }],
  }
}

export function outagesChartData(
  pannes: Indicators['pannes'],
  labels: { count: string; downtime: string; ongoing: string },
): ChartData<'polarArea'> | null {
  if (!pannes.accessible) return null
  return {
    labels: [labels.count, labels.downtime, labels.ongoing],
    datasets: [{
      data: [pannes.nombre, pannes.minutes_indisponibles, pannes.en_cours],
      backgroundColor: [
        `${BI_PALETTE.clay}cc`,
        `${BI_PALETTE.ochre}cc`,
        `${BI_PALETTE.sky}cc`,
      ],
      borderWidth: 0,
    }],
  }
}
