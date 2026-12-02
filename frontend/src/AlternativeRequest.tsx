import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { tomorrowMorning, date } from './format'
import { proposeAlternative } from './workspaceApi'
import { ResourceForm } from './workspace'
import type { AlternativeProposal } from './types'

export function proposalHref(proposal: Partial<AlternativeProposal>) {
  return `/huileries/${proposal.huilerie_id}?${new URLSearchParams({
    quantite: proposal.quantite_kg ?? '', debut: proposal.debut_prevu ?? '' })}`
}

export function AlternativeRequest({ booking }: { booking: number }) {
  const { t, i18n } = useTranslation('insights')
  const [open, setOpen] = useState(false)
  const [proposal, setProposal] = useState<Partial<AlternativeProposal> | null>(null)
  return <section className="alternative-request">
    <button
      className={`secondary-button alternative-request-toggle${open ? ' is-open' : ''}`}
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
    >
      {t('alternative')}
    </button>
    {open && <ResourceForm title={t('alternative')} note={t('alternativeHelp')} fields={[
      { name: 'debut_prevu', label: t('desiredStart'), type: 'datetime', required: true, value: tomorrowMorning() },
      { name: 'rayon_km', label: t('radius'), type: 'float', required: true, min: .01, max: 500, value: 50 },
      { name: 'attente_max_minutes', label: t('wait'), type: 'integer', required: true, min: 0, max: 10080, value: 180 },
    ]} save={async body => {
      const notice = await proposeAlternative(booking, body)
      setProposal(notice.proposition ?? null)
      return notice
    }} onSaved={() => setOpen(false)} />}
    {proposal?.huilerie_id && <div role="status" className="booking-receipt"><p>{t('proposalSaved')}</p>
      <p>{proposal.huilerie_nom} · {date(proposal.debut_prevu!, i18n.resolvedLanguage ?? 'fr')}</p>
      <Link to={proposalHref(proposal)}>{t('viewProposal')}</Link><p className="field-hint">{t('proposalHelp')}</p>
    </div>}
  </section>
}
