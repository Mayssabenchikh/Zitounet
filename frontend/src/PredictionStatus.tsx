import { useTranslation } from 'react-i18next'
import { date, number } from './format'
import type { DurationEvaluation } from './types'
import { QueryState, usePrivateQuery } from './workspace'
import { getPredictionStatus } from './workspaceApi'

export function PredictionStatusPanel() {
  const { t, i18n } = useTranslation('predictions')
  const language = i18n.resolvedLanguage ?? 'fr'
  const query = usePrivateQuery(['predictions'], signal => getPredictionStatus(signal))
  const data = query.data
  return <section className="management-card" aria-labelledby="prediction-heading">
    <h2 id="prediction-heading">{t('title')}</h2>
    <QueryState query={query}>{data && <>
      <p>{t('production')}</p><p className="field-hint">{t('formula')}</p>
      <p>{t('eligible', { count: data.historique.eligibles, total: number(data.historique.eligibles, language) })}</p>
      <p>{t('excluded', { total: number(Object.values(data.historique.exclusions).reduce((a, b) => a + b, 0), language) })}</p>
      <p className="field-hint">{t('qualification')}</p>
      <Evaluation title={t('real')} evaluation={data.derniere_evaluation_reelle} />
      <Evaluation title={t('simulation')} evaluation={data.derniere_simulation} />
      <p className="field-hint">{t('experimental')}</p>
    </>}</QueryState>
  </section>
}

function Evaluation({ title, evaluation }: { title: string; evaluation: DurationEvaluation | null }) {
  const { t, i18n } = useTranslation('predictions')
  const language = i18n.resolvedLanguage ?? 'fr'
  return <article className="prediction-report"><h3>{title}</h3>
    {!evaluation ? <p>{t('noEvaluation')}</p> : <>
      <p>{date(evaluation.created_at, language)} · {t(evaluation.statut === 'evalue' ? 'evaluated' : 'insufficient')}</p>
      <p>{t('split', { train: number(evaluation.rapport.entrainement, language), test: number(evaluation.rapport.validation, language) })}</p>
      {evaluation.rapport.mae_minutes === null ? <p>{t('noMetric')}</p> : <dl>
        <dt>{t('mae')}</dt><dd>{t('minutes', { value: number(evaluation.rapport.mae_minutes, language) })}</dd>
        <dt>{t('baselineMae')}</dt><dd>{t('minutes', { value: number(evaluation.rapport.mae_reference_minutes!, language) })}</dd>
        <dt>{t('roundedMae')}</dt><dd>{t('minutes', { value: number(evaluation.rapport.mae_arrondie_minutes!, language) })}</dd>
      </dl>}
    </>}
  </article>
}
