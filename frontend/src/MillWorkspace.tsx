import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from './Auth'
import { date, isoToTunisInput, number, tomorrowMorning } from './format'
import { createIncident, changeIncident, getIncidents, getLines, getManagedMill, getManagedMills, getMembers,
  getOpenings, revokeMember, saveLine, saveMember, saveMill, saveOpening, savePosition, transferMill, archiveMill } from './workspaceApi'
import { AccountGate, ActionButton, Pager, QueryState, ResourceForm, usePrivateQuery, WorkspaceNav, type FormField } from './workspace'
import type { Line, ManagedMill, Opening } from './types'

export function MillsWorkspacePage() { return <AccountGate><MillsWorkspace /></AccountGate> }
function MillsWorkspace() {
  const { t, i18n } = useTranslation(['workspace', 'portal'])
  const { user } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const query = usePrivateQuery(['managed-mills', page], signal => getManagedMills(page, signal))
  const admin = !!user?.is_administrator || user?.role === 'admin'
  return <main className="workspace-page"><WorkspaceNav /><h1>{t('manageMills')}</h1>
    <p className="dashboard-intro">{t('portal:chooseMillSection')}</p>
    {(user?.role === 'proprietaire' || admin) && <button type="button" className="primary-button" onClick={() => setCreating(!creating)}>{t('newMill')}</button>}
    {creating && <ResourceForm title={t('newMill')} fields={[
      ...millFields(t), ...(admin ? [{ name: 'proprietaire_id', label: t('ownerId'), type: 'integer' as const, min: 1, required: true }] : []),
    ]} save={async body => { const mill = await saveMill(body); navigate(`/gestion/${mill.id}`); return mill }} />}
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noMills')}</p>}
      <div className="management-grid">{query.data?.results.map(mill => <article className="management-card mill-card-actions" key={mill.id}>
        <span className={`badge status-${mill.statut}`}>{t(`statuses.${mill.statut}`)}</span>
        <h2><Link to={`/gestion/${mill.id}${params.get('section') ? `?${params}` : ''}`}>{mill.nom}</Link></h2>
        <p>{mill.adresse} · {mill.gouvernorat}</p>
        <p>{t(mill.permissions.gerer ? 'managerAccess' : 'operatorAccess')}</p>
        <div className="mill-section-links">
          <Link to={`/gestion/${mill.id}?section=summary`}>{t('summary')}</Link>
          <Link to={`/gestion/${mill.id}?section=lines`}>{t('lines')}</Link>
          <Link to={`/gestion/${mill.id}?section=openings`}>{t('openings')}</Link>
          <Link to={`/gestion/${mill.id}?section=incidents`}>{t('incidents')}</Link>
          {mill.permissions.gerer_membres && <Link to={`/gestion/${mill.id}?section=team`}>{t('team')}</Link>}
          <Link to={`/planning?huilerie=${mill.id}`}>{t('planning')}</Link>
        </div>
      </article>)}</div>
      <p className="field-hint">{t('total', { amount: number(query.data?.count ?? 0, i18n.resolvedLanguage ?? 'fr') })}</p>
      <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
    </QueryState>
  </main>
}

type Translate = (key: string) => string
function millFields(t: Translate, mill?: ManagedMill): FormField[] {
  return [
    { name: 'nom', label: t('millName'), required: true, maxLength: 150, value: mill?.nom },
    { name: 'adresse', label: t('address'), required: true, maxLength: 255, value: mill?.adresse },
    { name: 'gouvernorat', label: t('governorate'), required: true, maxLength: 100, value: mill?.gouvernorat },
    { name: 'telephone', label: t('phone'), maxLength: 20, value: mill?.telephone },
  ]
}

export function MillDetailPage() {
  const { id } = useParams()
  return <AccountGate><MillDetail key={id} id={Number(id)} /></AccountGate>
}
function MillDetail({ id }: { id: number }) {
  const { t, i18n } = useTranslation('workspace')
  const [params, setParams] = useSearchParams()
  const section = params.get('section')
  const tab = ['lines', 'incidents', 'openings', 'team'].includes(section ?? '') ? section! : 'summary'
  const setTab = (value: string) => setParams({ section: value })
  const query = usePrivateQuery(['managed-mill', id], signal => getManagedMill(id, signal), Number.isSafeInteger(id) && id > 0)
  if (!Number.isSafeInteger(id) || id <= 0) return <main className="workspace-page"><p>{t('notFound')}</p></main>
  return <main className="workspace-page"><WorkspaceNav />
    <QueryState query={query}>{query.data && <>
      <p className="eyebrow">{t('millWorkspace')}</p><h1>{query.data.nom}</h1>
      <nav className="section-nav" aria-label={t('millSections')}>
        {['summary', 'lines', 'openings', ...(query.data.permissions.gerer_membres ? ['team'] : [])].map(value =>
          <button type="button" key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{t(value)}</button>)}
        <Link to={`/planning?huilerie=${id}`}>{t('planning')}</Link>
      </nav>
      {tab === 'summary' && <MillSummary mill={query.data} />}
      {['lines', 'incidents'].includes(tab) && <LinesPanel mill={query.data} incidentsFirst={tab === 'incidents'} />}
      {tab === 'openings' && <OpeningsPanel mill={query.data} />}
      {tab === 'team' && query.data.permissions.gerer_membres && <TeamPanel mill={query.data} />}
    </>}</QueryState>
  </main>
}
function MillSummary({ mill }: { mill: ManagedMill }) {
  const { t, i18n } = useTranslation('workspace')
  const client = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const [archiveConfirmed, setArchiveConfirmed] = useState(false)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveError, setArchiveError] = useState('')

  async function submitArchive(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!archiveConfirmed || archiveBusy) return
    setArchiveBusy(true); setArchiveError('')
    try {
      await archiveMill(mill.id)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['private'] }),
      ])
      setArchiveOpen(false)
    } catch (reason) {
      setArchiveError(reason instanceof Error ? reason.message : t('archiveError'))
    } finally { setArchiveBusy(false) }
  }

  return <section><h2>{t('summary')}</h2><p>{mill.adresse} · {mill.gouvernorat}</p>
    <p><span className={`badge status-${mill.statut}`}>{t(`statuses.${mill.statut}`)}</span></p>
    {mill.archivee_le && <p role="status">{t('archivedMill')} <time dateTime={mill.archivee_le}>{date(mill.archivee_le, i18n.resolvedLanguage ?? 'fr')}</time></p>}
    <p dir="ltr">{mill.telephone}</p>
    <p>{mill.latitude == null ? t('noPosition') : <bdi>{mill.latitude}, {mill.longitude}</bdi>}</p>
    {mill.permissions.gerer && <>
      <button type="button" className="text-button" onClick={() => setEditing(!editing)}>{t('editMill')}</button>
      {editing && <ResourceForm title={t('editMill')} note={t('impactWarning')} fields={[
        ...millFields(t, mill), { name: 'statut', label: t('status'), type: 'select', value: mill.statut,
          choices: ['brouillon', 'active', 'suspendue'].map(value => ({ value, label: t(`statuses.${value}`) })) },
      ]} save={body => saveMill(body, mill.id)} onSaved={() => setEditing(false)} />}
      {!archiveOpen && <button type="button" className="text-button" onClick={() => {
        setArchiveConfirmed(false); setArchiveError(''); setArchiveOpen(true)
      }}>{t('archiveMill')}</button>}
      {archiveOpen && <form onSubmit={submitArchive} className="archive-confirmation">
        <p>{t('archiveImpact')}</p>
        <label><input type="checkbox" checked={archiveConfirmed} disabled={archiveBusy}
          onChange={event => setArchiveConfirmed(event.target.checked)} /> {t('archiveConfirm')}</label>
        {archiveError && <p role="alert" className="error">{archiveError}</p>}
        <button type="submit" className="primary-button" disabled={!archiveConfirmed || archiveBusy}>
          {t(archiveBusy ? 'archiveSaving' : 'archiveSubmit')}
        </button>
        <button type="button" className="text-button" disabled={archiveBusy}
          onClick={() => setArchiveOpen(false)}>{t('archiveCancel')}</button>
      </form>}
      <ResourceForm key={`${mill.id}-gps-${mill.longitude}-${mill.latitude}`} title={t('location')} fields={[
        { name: 'latitude', label: t('latitude'), type: 'float', required: true, min: -90, max: 90, value: mill.latitude ?? '' },
        { name: 'longitude', label: t('longitude'), type: 'float', required: true, min: -180, max: 180, value: mill.longitude ?? '' },
      ]} save={body => savePosition(mill.id, body)} />
    </>}
  </section>
}

function LinesPanel({ mill, incidentsFirst = false }: { mill: ManagedMill; incidentsFirst?: boolean }) {
  const { t, i18n } = useTranslation('workspace')
  const [page, setPage] = useState(1)
  const [edit, setEdit] = useState<Line | 'new' | null>(null)
  const [incidents, setIncidents] = useState<Line | null>(null)
  const query = usePrivateQuery(['lines', mill.id, page], signal => getLines(mill.id, page, signal))
  const current = edit && edit !== 'new' ? edit : undefined
  return <section><h2>{t('lines')}</h2>
    {incidentsFirst && <p className="field-hint">{t('portal:selectIncidentLine')}</p>}
    {mill.permissions.gerer && <button type="button" className="primary-button" onClick={() => setEdit(edit ? null : 'new')}>{t('newLine')}</button>}
    {edit && mill.permissions.gerer && <ResourceForm key={current?.id ?? 'new'} title={t(current ? 'editLine' : 'newLine')}
      note={t('impactWarning')} fields={[
        { name: 'nom', label: t('lineName'), required: true, maxLength: 100, value: current?.nom },
        { name: 'capacite_kg_h', label: t('capacity'), type: 'integer', required: true, min: 1, max: 2147483647, value: current?.capacite_kg_h ?? 1000 },
        { name: 'tampon_minutes', label: t('buffer'), type: 'integer', required: true, min: 0, max: 2147483647, value: current?.tampon_minutes ?? 15 },
        ...(current ? [{ name: 'active', label: t('active'), type: 'checkbox' as const, value: current.active }] : []),
      ]} save={body => saveLine(mill.id, body, current?.id)} onSaved={() => setEdit(null)} />}
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noLines')}</p>}
      <div className="management-grid">{query.data?.results.map(line => <article className="management-card" key={line.id}>
        <span className={`badge ${line.active ? 'status-active' : 'status-annulee'}`}>{t(line.active ? 'active' : 'inactive')}</span>
        <h3>{line.nom}</h3><p>{t('capacityValue', { amount: number(line.capacite_kg_h, i18n.resolvedLanguage ?? 'fr') })}</p>
        <p>{t('bufferValue', { amount: number(line.tampon_minutes, i18n.resolvedLanguage ?? 'fr') })}</p>
        <div className="button-row">{mill.permissions.gerer && <button type="button" className="text-button" onClick={() => setEdit(line)}>{t('editLine')}</button>}
          <button type="button" className="text-button" onClick={() => setIncidents(incidents?.id === line.id ? null : line)}>{t('incidents')}</button></div>
      </article>)}</div><Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
      {incidents && <IncidentsPanel key={incidents.id} line={incidents} mill={mill} />}
    </QueryState>
  </section>
}

function OpeningsPanel({ mill }: { mill: ManagedMill }) {
  const { t, i18n } = useTranslation('workspace')
  const [page, setPage] = useState(1)
  const [edit, setEdit] = useState<Opening | 'new' | null>(null)
  const query = usePrivateQuery(['openings', mill.id, page], signal => getOpenings(mill.id, page, signal))
  const current = edit && edit !== 'new' ? edit : undefined
  return <section><h2>{t('openings')}</h2>
    {mill.permissions.gerer && <button type="button" className="primary-button" onClick={() => setEdit(edit ? null : 'new')}>{t('newOpening')}</button>}
    {edit && mill.permissions.gerer && <ResourceForm key={current?.id ?? 'new'} title={t(current ? 'editOpening' : 'newOpening')}
      note={t('openingHelp')} fields={[
        { name: 'debut', label: t('start'), type: 'datetime', required: true, value: current ? isoToTunisInput(current.debut) : tomorrowMorning() },
        { name: 'fin', label: t('end'), type: 'datetime', required: true, value: current ? isoToTunisInput(current.fin) : tomorrowMorning().replace('T09:00', 'T18:00') },
        { name: 'statut', label: t('status'), type: 'select', value: current?.statut ?? 'ouverte', choices: ['ouverte', 'fermee'].map(value => ({ value, label: t(`statuses.${value}`) })) },
        { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 255, value: current?.motif },
        ...(current ? [{ name: 'active', label: t('active'), type: 'checkbox' as const, value: current.active }] : []),
      ]} save={body => saveOpening(mill.id, body, current?.id)} onSaved={() => setEdit(null)} />}
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noOpenings')}</p>}
      <div className="management-grid">{query.data?.results.map(opening => <article className="management-card" key={opening.id}>
        <span className={`badge status-${opening.statut}`}>{t(`statuses.${opening.statut}`)}</span>
        <p>{date(opening.debut, i18n.resolvedLanguage ?? 'fr')} → {date(opening.fin, i18n.resolvedLanguage ?? 'fr')}</p>
        <p>{opening.motif}</p><p>{t(opening.active ? 'active' : 'inactive')}</p>
        {mill.permissions.gerer && <button type="button" className="text-button" onClick={() => setEdit(opening)}>{t('editOpening')}</button>}
      </article>)}</div><Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
    </QueryState>
  </section>
}

function IncidentsPanel({ line, mill }: { line: Line; mill: ManagedMill }) {
  const { t, i18n } = useTranslation('workspace')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [action, setAction] = useState<{ id: number; kind: 'prolonger' | 'resoudre' | 'annuler'; end: string } | null>(null)
  const query = usePrivateQuery(['incidents', line.id, page], signal => getIncidents(line.id, page, signal))
  return <section className="subpanel"><h3>{t('incidentsFor', { name: line.nom })}</h3>
    {(mill.permissions.signaler_panne || mill.permissions.gerer) && <button type="button" className="primary-button" onClick={() => setCreating(!creating)}>{t('newIncident')}</button>}
    {creating && <ResourceForm title={t('newIncident')} note={t('incidentHelp')} fields={[
      { name: 'debut', label: t('start'), type: 'datetime', required: true, value: isoToTunisInput(new Date().toISOString()) },
      { name: 'fin', label: t('end'), type: 'datetime', required: true, value: isoToTunisInput(new Date(Date.now() + 3600000).toISOString()) },
      { name: 'nature', label: t('incidentType'), type: 'select', value: 'panne', choices: (mill.permissions.gerer ? ['panne', 'maintenance', 'autre'] : ['panne']).map(value => ({ value, label: t(`types.${value}`) })) },
      { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 255, required: true },
    ]} save={body => createIncident(line.id, body)} onSaved={() => setCreating(false)} />}
    {action && mill.permissions.gerer && <ResourceForm key={`${action.id}-${action.kind}`} title={t(`incidentActions.${action.kind}`)} fields={
      action.kind === 'prolonger' ? [{ name: 'fin', label: t('end'), type: 'datetime', required: true, value: isoToTunisInput(action.end) }]
        : [{ name: action.kind === 'resoudre' ? 'resolution' : 'motif', label: t('reason'), type: 'textarea', required: true, maxLength: 255 }]
    } save={body => changeIncident(action.id, action.kind, body)} onSaved={() => setAction(null)} />}
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noIncidents')}</p>}
      {query.data?.results.map(incident => <article className="management-card" key={incident.id}>
        <h4>{t(`types.${incident.nature}`)}</h4><p>{incident.motif}</p>
        <p>{date(incident.debut, i18n.resolvedLanguage ?? 'fr')} → {date(incident.fin_effective, i18n.resolvedLanguage ?? 'fr')}</p>
        <p>{t(incident.annulee ? 'incidentCancelled' : incident.resolue_le ? 'incidentResolved' : 'incidentDeclared')}</p>
        {incident.resolution && <p>{incident.resolution}</p>}
        {mill.permissions.gerer && !incident.annulee && !incident.resolue_le && <div className="button-row">
          {(['prolonger', Date.parse(incident.debut) > Date.now() ? 'annuler' : 'resoudre'] as const).map(kind =>
            <button key={kind} type="button" className="text-button" onClick={() => setAction({ id: incident.id, kind, end: incident.fin })}>{t(`incidentActions.${kind}`)}</button>)}
        </div>}
      </article>)}<Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
    </QueryState>
  </section>
}

function TeamPanel({ mill }: { mill: ManagedMill }) {
  const { t } = useTranslation('workspace')
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const query = usePrivateQuery(['members', mill.id, page], signal => getMembers(mill.id, page, signal))
  return <section><h2>{t('team')}</h2>
    <ResourceForm title={t('grantMember')} note={t('memberHelp')} fields={[
      { name: 'utilisateur_id', label: t('userId'), type: 'integer', required: true, min: 1 },
      { name: 'role_local', label: t('localRole'), type: 'select', value: 'agent', choices: ['agent', 'gestionnaire'].map(value => ({ value, label: t(`roles.${value}`) })) },
      { name: 'peut_signaler_panne', label: t('canReport'), type: 'checkbox', value: false },
    ]} save={body => saveMember(mill.id, body)} />
    <QueryState query={query}>
      {query.data?.results.length === 0 && <p>{t('noMembers')}</p>}
      {query.data?.results.map(member => <article className="management-card" key={member.id}>
        <h3>{member.utilisateur_nom}</h3><p>{t(`roles.${member.role_local}`)} · {t(member.active ? 'active' : 'inactive')}</p>
        <p>{t(member.peut_signaler_panne ? 'canReport' : 'cannotReport')}</p>
        {member.active && <ActionButton action={() => revokeMember(mill.id, member.utilisateur_id)}>{t('revokeMember')}</ActionButton>}
      </article>)}<Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} />
    </QueryState>
    <details className="subpanel"><summary>{t('transferMill')}</summary>
      <ResourceForm title={t('transferMill')} note={t('transferHelp')} fields={[
        { name: 'proprietaire_id', label: t('ownerId'), type: 'integer', min: 1, required: true },
      ]} save={body => transferMill(mill.id, body)} onSaved={() => navigate('/gestion')} />
    </details>
  </section>
}
