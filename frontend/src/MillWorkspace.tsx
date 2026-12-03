import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from './Auth'
import { date, isoToTunisInput, number, timeOfDay, tomorrowMorning } from './format'
import { StatusPage } from './app/Access'
import { createAgentAccount, createIncident, changeIncident, deactivateAgentAccount, getAgentAccounts,
  getAssignableAgents, getIncidents, getLines, getManagedMill, getManagedMills, getMembers, getOpenings,
  revokeMember, saveLine, saveMember, saveMill, saveOpening, savePosition, archiveMill,
  updateAgentAccount, uploadMillPhoto } from './workspaceApi'
import { AccountGate, ActionButton, Pager, QueryState, ResourceForm, usePrivateQuery, useWorkspaceMutation, type FormField } from './workspace'
import {
  isInTunisia,
  TUNISIA_MAX_LATITUDE, TUNISIA_MAX_LONGITUDE,
  TUNISIA_MIN_LATITUDE, TUNISIA_MIN_LONGITUDE,
} from './geo'
import { Icon } from './Visuals'
import type { AgentAccount, Line, ManagedMill, Opening } from './types'

type MillDialog =
  | { type: 'create' }
  | { type: 'edit'; mill: ManagedMill }
  | { type: 'archive'; mill: ManagedMill }

export function MillsWorkspacePage() { return <AccountGate staff><MillsWorkspace /></AccountGate> }
function MillsWorkspace() {
  const { t, i18n } = useTranslation(['workspace', 'portal', 'common'])
  const { user } = useAuth()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<MillDialog | null>(null)
  const [formKey, setFormKey] = useState(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const query = usePrivateQuery(['managed-mills', page], signal => getManagedMills(page, signal))
  const canCreate = user?.role === 'proprietaire'
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (dialog) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [dialog])
  const closeDialog = () => setDialog(null)
  return <main className="workspace-page mills-workspace">
    <header className="mills-toolbar">
      <div className="mills-toolbar-copy">
        <span className="mills-toolbar-icon" aria-hidden="true"><Icon name="oil" /></span>
        <div>
          <h1>{t('manageMills')}</h1>
          <p className="dashboard-intro">{t('portal:chooseMillSection')}</p>
        </div>
      </div>
      {canCreate && <button type="button" className="primary-button mills-add-button"
        onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'create' }) }}>
        <Icon name="plus" />
        <span>{t('newMill')}</span>
      </button>}
    </header>
    <section className="mills-panel">
      <div className="mills-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t('noMills')}</p>
            : <div className="mills-list">{query.data?.results.map(mill => {
              const querySuffix = params.get('section') ? `?${params}` : ''
              return <article className="mill-row-card" key={mill.id}>
                <div className="mill-row-photo">
                  {mill.photo_url
                    ? <img src={mill.photo_url} alt="" />
                    : <span className="mill-row-photo-fallback" aria-hidden="true"><Icon name="mill" /></span>}
                </div>
                <div className="mill-row-main">
                  <div className="mill-row-title">
                    <h2>{mill.nom}</h2>
                    <MillStatusDot status={mill.statut} label={t(`statuses.${mill.statut}`)} />
                  </div>
                  <p className="mill-row-address">
                    <Icon name="pin" />
                    <span>{mill.adresse} · {mill.gouvernorat}</span>
                  </p>
                  <p className="mill-row-access">{t(mill.permissions.gerer ? 'managerAccess' : 'operatorAccess')}</p>
                </div>
                <div className="mill-row-actions">
                  <Link to={`/gestion/${mill.id}${querySuffix}`} className="icon-button"
                    aria-label={t('viewMill', { name: mill.nom })}>
                    <Icon name="eye" />
                  </Link>
                  {mill.permissions.gerer && <>
                    <button type="button" className="icon-button confirm-button" aria-label={t('editMill')}
                      onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'edit', mill }) }}>
                      <Icon name="edit" />
                    </button>
                    <button type="button" className="icon-button danger-button" aria-label={t('archiveMill')}
                      onClick={() => setDialog({ type: 'archive', mill })}>
                      <Icon name="trash" />
                    </button>
                  </>}
                </div>
              </article>
            })}</div>}
        </QueryState>
      </div>
      <div className="mills-pagination">
        <p className="mills-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, i18n.resolvedLanguage ?? 'fr') })}
        </p>
        <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </section>
    <dialog ref={dialogRef} className="agents-dialog mills-dialog"
      aria-labelledby={dialog?.type === 'archive' ? 'mill-archive-title' : 'mill-form-title'}
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {dialog?.type === 'create' && <div className="agents-dialog-body mills-dialog-body">
        <MillDialogHead titleId="mill-form-title" title={t('newMill')} icon="plus" onClose={closeDialog} />
        <ResourceForm key={formKey} title={t('newMill')} fields={millFields(t)} save={async body => {
          const mill = await saveMill(body)
          navigate(`/gestion/${mill.id}`)
          return mill
        }} onSaved={closeDialog} />
      </div>}
      {dialog?.type === 'edit' && <div className="agents-dialog-body mills-dialog-body">
        <MillDialogHead titleId="mill-form-title" title={t('editMill')} icon="edit" onClose={closeDialog}
          note={t('impactWarning')} />
        <ResourceForm key={formKey} title={t('editMill')} fields={[
          ...millFields(t, dialog.mill),
          { name: 'statut', label: t('status'), type: 'select', value: dialog.mill.statut,
            choices: ['brouillon', 'active', 'suspendue'].map(value => ({ value, label: t(`statuses.${value}`) })) },
        ]} save={body => saveMill(body, dialog.mill.id)} onSaved={closeDialog} />
      </div>}
      {dialog?.type === 'archive' && <MillArchiveDialog mill={dialog.mill} onClose={closeDialog}
        onArchived={async () => {
          await client.invalidateQueries({ queryKey: ['private'] })
          closeDialog()
        }} />}
    </dialog>
  </main>
}

function MillDialogHead({ titleId, title, note, icon, onClose }: {
  titleId: string; title: string; note?: string; icon: 'plus' | 'edit' | 'trash' | 'alert'; onClose: () => void
}) {
  const { t } = useTranslation('common')
  const badgeIcon = icon === 'plus' ? 'mill' : icon
  return <div className="agents-dialog-head">
    <div className="agents-dialog-title">
      <span className="agents-dialog-badge" aria-hidden="true"><Icon name={badgeIcon} /></span>
      <div>
        <h2 id={titleId}>{title}</h2>
        {note && <p>{note}</p>}
      </div>
    </div>
    <button type="button" className="icon-button agents-dialog-close" aria-label={t('close')} onClick={onClose}>
      <Icon name="close" />
    </button>
  </div>
}

function MillArchiveDialog({ mill, onClose, onArchived }: {
  mill: ManagedMill; onClose: () => void; onArchived: () => void | Promise<void>
}) {
  const { t } = useTranslation(['workspace', 'common'])
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirmed || busy) return
    setBusy(true); setError('')
    try {
      await archiveMill(mill.id)
      await onArchived()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('archiveError'))
    } finally { setBusy(false) }
  }
  return <form className="agents-dialog-body mills-dialog-body" onSubmit={submit}>
    <MillDialogHead titleId="mill-archive-title" title={t('archiveMill')} icon="trash" onClose={onClose} />
    <div className="mills-archive-copy">
      <p className="mills-archive-name">{mill.nom}</p>
      <p>{t('archiveImpact')}</p>
      <label className="mills-archive-check">
        <input type="checkbox" checked={confirmed} disabled={busy}
          onChange={event => setConfirmed(event.target.checked)} />
        <span>{t('archiveConfirm')}</span>
      </label>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
    <div className="agents-dialog-actions">
      <button type="button" className="text-button" disabled={busy} onClick={onClose}>{t('archiveCancel')}</button>
      <button type="submit" className="primary-button agents-save-button" disabled={!confirmed || busy}>
        {t(busy ? 'archiveSaving' : 'archiveSubmit')}
      </button>
    </div>
  </form>
}

type Translate = (key: string) => string
function millFields(t: Translate, mill?: ManagedMill): FormField[] {
  return [
    { name: 'nom', label: t('millName'), required: true, maxLength: 150, value: mill?.nom },
    { name: 'adresse', label: t('address'), required: true, maxLength: 255, value: mill?.adresse },
    { name: 'gouvernorat', label: t('governorate'), required: true, maxLength: 100, value: mill?.gouvernorat },
    { name: 'telephone', label: t('phone'), maxLength: 20, value: mill?.telephone },
    { name: 'tarif_trituration_tnd_kg', label: t('triturationTariff'), type: 'decimal', required: true,
      decimalPlaces: 3, value: mill?.tarif_trituration_tnd_kg ?? '0.180' },
  ]
}

export function MillDetailPage() {
  const { id } = useParams()
  return <AccountGate staff><MillDetail key={id} id={Number(id)} /></AccountGate>
}
function MillDetail({ id }: { id: number }) {
  const { t } = useTranslation('workspace')
  const [params, setParams] = useSearchParams()
  const section = params.get('section')
  const tab = ['lines', 'incidents', 'openings', 'team'].includes(section ?? '') ? section! : 'summary'
  const setTab = (value: string) => setParams({ section: value })
  const query = usePrivateQuery(['managed-mill', id], signal => getManagedMill(id, signal), Number.isSafeInteger(id) && id > 0)
  if (!Number.isSafeInteger(id) || id <= 0) return <main className="workspace-page"><p>{t('notFound')}</p></main>
  return <main className="workspace-page mill-detail-page">
    <QueryState query={query}>{query.data && <>
      <p className="eyebrow">{t('millWorkspace')}</p><h1>{query.data.nom}</h1>
      <nav className="section-nav" aria-label={t('millSections')}>
        {['summary', 'lines', 'openings', ...(query.data.permissions.gerer_membres ? ['team'] : [])].map(value =>
          <button type="button" key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{t(value)}</button>)}
      </nav>
      {tab === 'summary' && <MillSummary mill={query.data} />}
      {['lines', 'incidents'].includes(tab) && <LinesPanel mill={query.data} incidentsFirst={tab === 'incidents'} />}
      {tab === 'openings' && <OpeningsPanel mill={query.data} />}
      {tab === 'team' && query.data.permissions.gerer_membres && <TeamPanel mill={query.data} />}
    </>}</QueryState>
  </main>
}
function MillStatusDot({ status, label }: { status: ManagedMill['statut']; label: string }) {
  return <span className={`mill-online-status mill-online-status--${status}`}>
    <span className="mill-online-dot" aria-hidden="true" />
    <span>{label}</span>
  </span>
}

function MillSummary({ mill }: { mill: ManagedMill }) {
  const { t, i18n } = useTranslation(['workspace', 'common', 'mills'])
  const client = useQueryClient()
  const canEdit = mill.permissions.gerer
  const [archiveOpen, setArchiveOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [photoError, setPhotoError] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)
  const [values, setValues] = useState({
    nom: mill.nom,
    adresse: mill.adresse,
    gouvernorat: mill.gouvernorat,
    telephone: mill.telephone ?? '',
    tarif_trituration_tnd_kg: mill.tarif_trituration_tnd_kg ?? '0.180',
    statut: mill.statut,
    latitude: mill.latitude == null ? '' : String(mill.latitude),
    longitude: mill.longitude == null ? '' : String(mill.longitude),
  })
  useEffect(() => {
    setValues({
      nom: mill.nom,
      adresse: mill.adresse,
      gouvernorat: mill.gouvernorat,
      telephone: mill.telephone ?? '',
      tarif_trituration_tnd_kg: mill.tarif_trituration_tnd_kg ?? '0.180',
      statut: mill.statut,
      latitude: mill.latitude == null ? '' : String(mill.latitude),
      longitude: mill.longitude == null ? '' : String(mill.longitude),
    })
  }, [mill])
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (archiveOpen) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [archiveOpen])

  const dirty = values.nom !== mill.nom
    || values.adresse !== mill.adresse
    || values.gouvernorat !== mill.gouvernorat
    || values.telephone !== (mill.telephone ?? '')
    || values.tarif_trituration_tnd_kg !== (mill.tarif_trituration_tnd_kg ?? '0.180')
    || values.statut !== mill.statut
    || values.latitude !== (mill.latitude == null ? '' : String(mill.latitude))
    || values.longitude !== (mill.longitude == null ? '' : String(mill.longitude))

  const mutation = useWorkspaceMutation(async () => {
    await saveMill({
      nom: values.nom.trim(),
      adresse: values.adresse.trim(),
      gouvernorat: values.gouvernorat.trim(),
      telephone: values.telephone.trim(),
      tarif_trituration_tnd_kg: values.tarif_trituration_tnd_kg.trim(),
      statut: values.statut,
    }, mill.id)
    const lat = values.latitude.trim()
    const lng = values.longitude.trim()
    if (lat !== '' && lng !== '') {
      const latitude = Number(lat)
      const longitude = Number(lng)
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !isInTunisia(latitude, longitude)) {
        throw new Error(t('mills:invalidCoordinates'))
      }
      await savePosition(mill.id, { latitude, longitude })
    }
  })

  function update<K extends keyof typeof values>(field: K, value: (typeof values)[K]) {
    setValues(current => ({ ...current, [field]: value }))
  }

  async function onPhotoSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file || photoBusy) return
    setPhotoBusy(true); setPhotoError('')
    try {
      await uploadMillPhoto(mill.id, file)
      await client.invalidateQueries({ queryKey: ['private'] })
    } catch (reason) {
      setPhotoError(reason instanceof Error ? reason.message : t('photoUploadError'))
    } finally { setPhotoBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!canEdit || mutation.isPending) return
    mutation.mutate(undefined)
  }

  return <>
    <section className="mill-summary mill-summary-shell" aria-labelledby="mill-summary-heading">
      <div className="mill-summary-photo-pane">
        <div className="mill-summary-photo">
          {mill.photo_url
            ? <img src={mill.photo_url} alt="" />
            : <span className="mill-row-photo-fallback" aria-hidden="true"><Icon name="mill" /></span>}
          {canEdit && <label className="mill-photo-upload">
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden disabled={photoBusy}
              aria-label={t('uploadMillPhoto')}
              onChange={event => void onPhotoSelected(event)} />
            <Icon name="edit" />
            <span aria-hidden="true">{photoBusy ? '…' : t('uploadMillPhoto')}</span>
          </label>}
          {photoError && <p role="alert" className="error">{photoError}</p>}
        </div>
      </div>
      <form className="mill-summary-form-pane" onSubmit={submit} aria-label={t('summary')}>
        <header className="mill-summary-form-head">
          <div>
            <p className="mill-summary-kicker">{t('summary')}</p>
            <h2 id="mill-summary-heading">{values.nom || mill.nom}</h2>
          </div>
          <MillStatusDot status={values.statut} label={t(`statuses.${values.statut}`)} />
        </header>
        {mill.archivee_le && <p role="status" className="mill-summary-archived">{t('archivedMill')} <time dateTime={mill.archivee_le}>{date(mill.archivee_le, i18n.resolvedLanguage ?? 'fr')}</time></p>}
        <p className="field-hint mill-summary-impact">{t('impactWarning')}</p>
        <div className="mill-summary-fields" data-readonly={!canEdit || undefined}>
          <label className="mill-summary-field mill-summary-field-full">
            <span>{t('millName')}</span>
            <input required maxLength={150} value={values.nom} disabled={!canEdit || mutation.isPending}
              onChange={event => update('nom', event.target.value)} />
          </label>
          <label className="mill-summary-field mill-summary-field-full">
            <span>{t('address')}</span>
            <input required maxLength={255} value={values.adresse} disabled={!canEdit || mutation.isPending}
              onChange={event => update('adresse', event.target.value)} />
          </label>
          <label className="mill-summary-field">
            <span>{t('governorate')}</span>
            <input required maxLength={100} value={values.gouvernorat} disabled={!canEdit || mutation.isPending}
              onChange={event => update('gouvernorat', event.target.value)} />
          </label>
          <label className="mill-summary-field">
            <span>{t('phone')}</span>
            <input maxLength={20} dir="ltr" value={values.telephone} disabled={!canEdit || mutation.isPending}
              onChange={event => update('telephone', event.target.value)} />
          </label>
          <label className="mill-summary-field">
            <span>{t('triturationTariff')}</span>
            <input type="number" min="0.001" step="0.001" inputMode="decimal" dir="ltr" required
              value={values.tarif_trituration_tnd_kg} disabled={!canEdit || mutation.isPending}
              onChange={event => update('tarif_trituration_tnd_kg', event.target.value)} />
          </label>
          <label className="mill-summary-field mill-summary-field-full">
            <span>{t('status')}</span>
            <select value={values.statut} disabled={!canEdit || mutation.isPending || !!mill.archivee_le}
              onChange={event => update('statut', event.target.value as ManagedMill['statut'])}>
              {['brouillon', 'active', 'suspendue'].map(value =>
                <option key={value} value={value}>{t(`statuses.${value}`)}</option>)}
            </select>
          </label>
          <div className="mill-summary-gps-block">
            <p className="mill-summary-gps-title">{t('location')}</p>
            <div className="mill-summary-gps-row">
              <label className="mill-summary-field">
                <span>{t('latitude')}</span>
                <input type="number" step="any" min={TUNISIA_MIN_LATITUDE} max={TUNISIA_MAX_LATITUDE} dir="ltr"
                  value={values.latitude} disabled={!canEdit || mutation.isPending}
                  onChange={event => update('latitude', event.target.value)} />
              </label>
              <label className="mill-summary-field">
                <span>{t('longitude')}</span>
                <input type="number" step="any" min={TUNISIA_MIN_LONGITUDE} max={TUNISIA_MAX_LONGITUDE} dir="ltr"
                  value={values.longitude} disabled={!canEdit || mutation.isPending}
                  onChange={event => update('longitude', event.target.value)} />
              </label>
            </div>
          </div>
        </div>
        {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
        {mutation.isSuccess && !dirty && <p role="status" className="mill-summary-saved">{t('saved')}</p>}
        {canEdit ? <div className="mill-summary-actions">
          <button type="submit" className="primary-button mills-action-button" disabled={!dirty || mutation.isPending}>
            <Icon name="save" />
            <span>{mutation.isPending ? t('common:loading') : t('save')}</span>
          </button>
          <button type="button" className="text-button mills-archive-button" disabled={mutation.isPending}
            onClick={() => setArchiveOpen(true)}>
            <Icon name="trash" />
            <span>{t('archiveMill')}</span>
          </button>
        </div> : <p className="mill-summary-readonly">{t('operatorAccess')}</p>}
      </form>
    </section>
    <dialog ref={dialogRef} className="agents-dialog mills-dialog" aria-labelledby="mill-archive-title"
      onClose={() => setArchiveOpen(false)}
      onCancel={event => { event.preventDefault(); setArchiveOpen(false) }}>
      {archiveOpen && <MillArchiveDialog mill={mill} onClose={() => setArchiveOpen(false)}
        onArchived={async () => {
          await client.invalidateQueries({ queryKey: ['private'] })
          setArchiveOpen(false)
        }} />}
    </dialog>
  </>
}

type LineDialog =
  | { type: 'create' }
  | { type: 'edit'; line: Line }
  | { type: 'incident'; line: Line }

function LinesPanel({ mill, incidentsFirst = false }: { mill: ManagedMill; incidentsFirst?: boolean }) {
  const { t, i18n } = useTranslation(['workspace', 'common', 'portal'])
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<LineDialog | null>(null)
  const [formKey, setFormKey] = useState(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const query = usePrivateQuery(['lines', mill.id, page], signal => getLines(mill.id, page, signal))
  const language = i18n.resolvedLanguage ?? 'fr'
  const canReport = mill.permissions.signaler_panne || mill.permissions.gerer
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (dialog) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [dialog])
  const closeDialog = () => setDialog(null)
  const current = dialog?.type === 'edit' ? dialog.line : undefined
  return <section className="lines-workspace">
    <header className="lines-toolbar">
      <div>
        <h2>{t('lines')}</h2>
        <p className="dashboard-intro">
          {incidentsFirst
            ? t('portal:selectIncidentLine')
            : canReport ? t('linesHelp') : t('linesHelpNoReport')}
        </p>
      </div>
      {mill.permissions.gerer && <button type="button" className="primary-button mills-add-button"
        onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'create' }) }}>
        <Icon name="plus" />
        <span>{t('newLine')}</span>
      </button>}
    </header>
    <div className="lines-panel">
      <div className="lines-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t('noLines')}</p>
            : <div className="table-scroll lines-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('lineName')}</th>
                      <th scope="col">{t('capacity')}</th>
                      <th scope="col">{t('buffer')}</th>
                      <th scope="col">{t('status')}</th>
                      <th scope="col"><span className="sr-only">{t('lineActions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data?.results.map(line => (
                      <tr key={line.id}>
                        <td><span className="lines-name">{line.nom}</span></td>
                        <td>{t('capacityValue', { amount: number(line.capacite_kg_h, language) })}</td>
                        <td>{t('bufferValue', { amount: number(line.tampon_minutes, language) })}</td>
                        <td>
                          <span className={`mill-online-status mill-online-status--${line.active ? 'active' : 'brouillon'}`}>
                            <span className="mill-online-dot" aria-hidden="true" />
                            <span>{t(line.active ? 'active' : 'inactive')}</span>
                          </span>
                        </td>
                        <td className="lines-table-actions">
                          <div className="lines-row-actions">
                            {mill.permissions.gerer && <button type="button" className="icon-button confirm-button"
                              aria-label={t('editLine')}
                              onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'edit', line }) }}>
                              <Icon name="edit" />
                            </button>}
                            {canReport && (
                              <button type="button" className="secondary-button lines-breakdown-button"
                                onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'incident', line }) }}>
                                <Icon name="alert" />
                                <span>{t('markBreakdown')}</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </QueryState>
      </div>
      <div className="lines-pagination">
        <p className="lines-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, language) })}
        </p>
        <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </div>
    <dialog ref={dialogRef} className="agents-dialog mills-dialog lines-dialog"
      aria-labelledby={dialog?.type === 'incident' ? 'line-incident-title' : 'line-form-title'}
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {(dialog?.type === 'create' || dialog?.type === 'edit') && mill.permissions.gerer && (
        <div className="agents-dialog-body mills-dialog-body">
          <MillDialogHead titleId="line-form-title"
            title={t(dialog.type === 'edit' ? 'editLine' : 'newLine')}
            icon={dialog.type === 'edit' ? 'edit' : 'plus'}
            note={t('impactWarning')}
            onClose={closeDialog} />
          <ResourceForm key={formKey} title={t(dialog.type === 'edit' ? 'editLine' : 'newLine')}
            fields={[
              { name: 'nom', label: t('lineName'), required: true, maxLength: 100, value: current?.nom },
              { name: 'capacite_kg_h', label: t('capacity'), type: 'integer', required: true, min: 1, max: 2147483647, value: current?.capacite_kg_h ?? 1000 },
              { name: 'tampon_minutes', label: t('buffer'), type: 'integer', required: true, min: 0, max: 2147483647, value: current?.tampon_minutes ?? 15 },
              ...(current ? [{ name: 'active', label: t('active'), type: 'checkbox' as const, value: current.active }] : []),
            ]}
            save={body => saveLine(mill.id, body, current?.id)}
            onSaved={closeDialog} />
        </div>
      )}
      {dialog?.type === 'incident' && (
        <div className="agents-dialog-body mills-dialog-body lines-incident-dialog">
          <MillDialogHead titleId="line-incident-title" title={t('markBreakdown')} icon="alert"
            note={`${dialog.line.nom} — ${t('incidentHelp')}`} onClose={closeDialog} />
          <ResourceForm key={formKey} title={t('newIncident')} note={t('incidentHelp')} fields={[
            { name: 'debut', label: t('start'), type: 'datetime', required: true, value: isoToTunisInput(new Date().toISOString()) },
            { name: 'fin', label: t('end'), type: 'datetime', required: true, value: isoToTunisInput(new Date(Date.now() + 3600000).toISOString()) },
            { name: 'nature', label: t('incidentType'), type: 'select', value: 'panne',
              choices: (mill.permissions.gerer ? ['panne', 'maintenance', 'autre'] : ['panne']).map(value => ({ value, label: t(`types.${value}`) })) },
            { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 255, required: true },
          ]} save={body => createIncident(dialog.line.id, body)} onSaved={closeDialog} />
          <IncidentsPanel key={dialog.line.id} line={dialog.line} mill={mill} compact />
        </div>
      )}
    </dialog>
  </section>
}

type OpeningDialog = { type: 'create'; day?: string } | { type: 'edit'; opening: Opening }

function tunisYmdParts(value: Date | string = new Date()) {
  const instant = typeof value === 'string' ? new Date(value) : value
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Tunis', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant).map(part => [part.type, part.value]))
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    key: `${parts.year}-${parts.month}-${parts.day}`,
  }
}

function tunisWeekdayMon0(ymd: string) {
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Tunis', weekday: 'short',
  }).format(new Date(`${ymd}T12:00:00+01:00`))
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(label)
}

function monthLabel(year: number, month: number, language: string) {
  return new Intl.DateTimeFormat(language === 'ar' ? 'ar-TN' : language === 'en' ? 'en-GB' : 'fr-TN', {
    month: 'long', year: 'numeric', timeZone: 'Africa/Tunis',
  }).format(new Date(`${year}-${String(month).padStart(2, '0')}-01T12:00:00+01:00`))
}

function buildMonthCells(year: number, month: number) {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const firstKey = `${year}-${String(month).padStart(2, '0')}-01`
  const offset = Math.max(0, tunisWeekdayMon0(firstKey))
  const cells: Array<{ key: string; day: number; inMonth: boolean } | null> = []
  for (let i = 0; i < offset; i += 1) cells.push(null)
  for (let day = 1; day <= days; day += 1) {
    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    cells.push({ key, day, inMonth: true })
  }
  while (cells.length % 7 !== 0) cells.push(null)
  return cells
}

function openingCoversDay(opening: Opening, dayKey: string) {
  const start = tunisYmdParts(opening.debut).key
  const end = tunisYmdParts(opening.fin).key
  return dayKey >= start && dayKey <= end
}

function OpeningsPanel({ mill }: { mill: ManagedMill }) {
  const { t, i18n } = useTranslation(['workspace', 'common'])
  const language = i18n.resolvedLanguage ?? 'fr'
  const today = tunisYmdParts()
  const [cursor, setCursor] = useState({ year: today.year, month: today.month })
  const [selectedDay, setSelectedDay] = useState(today.key)
  const [dialog, setDialog] = useState<OpeningDialog | null>(null)
  const [formKey, setFormKey] = useState(0)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const query = usePrivateQuery(['openings', mill.id, 1], signal => getOpenings(mill.id, 1, signal))
  const openings = query.data?.results ?? []
  const weekdays = t('calendarWeekdays', { returnObjects: true }) as string[]
  const cells = buildMonthCells(cursor.year, cursor.month)
  const dayOpenings = openings.filter(opening => openingCoversDay(opening, selectedDay))
  const current = dialog?.type === 'edit' ? dialog.opening : undefined
  const createDay = dialog?.type === 'create' ? (dialog.day ?? selectedDay) : selectedDay

  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (dialog) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [dialog])

  function shiftMonth(delta: number) {
    const date = new Date(Date.UTC(cursor.year, cursor.month - 1 + delta, 1))
    setCursor({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 })
  }

  function openCreate(day = selectedDay) {
    setFormKey(key => key + 1)
    setDialog({ type: 'create', day })
  }

  function openEdit(opening: Opening) {
    setFormKey(key => key + 1)
    setDialog({ type: 'edit', opening })
  }

  const closeDialog = () => setDialog(null)

  return <section className="openings-workspace">
    <header className="openings-toolbar">
      <div>
        <h2>{t('openings')}</h2>
        <p className="dashboard-intro">{t('openingsHelp')}</p>
      </div>
      <div className="openings-toolbar-actions">
        <div className="openings-legend" aria-hidden="true">
          <span><i className="openings-dot openings-dot-open" />{t('openingsLegendOpen')}</span>
          <span><i className="openings-dot openings-dot-closed" />{t('openingsLegendClosed')}</span>
        </div>
        {mill.permissions.gerer && <button type="button" className="primary-button mills-add-button"
          onClick={() => openCreate(selectedDay)}>
          <Icon name="plus" />
          <span>{t('newOpening')}</span>
        </button>}
      </div>
    </header>

    <div className="openings-shell">
      <div className="openings-calendar-card">
        <div className="openings-calendar-head">
          <div className="openings-calendar-nav">
            <button type="button" className="icon-button openings-nav-btn" aria-label={t('common:previous')}
              onClick={() => shiftMonth(-1)}>
              <Icon name="arrow" className="openings-nav-prev" />
            </button>
            <h3>{monthLabel(cursor.year, cursor.month, language)}</h3>
            <button type="button" className="icon-button openings-nav-btn" aria-label={t('common:next')}
              onClick={() => shiftMonth(1)}>
              <Icon name="arrow" />
            </button>
          </div>
          <button type="button" className="openings-today-btn" onClick={() => {
            setCursor({ year: today.year, month: today.month })
            setSelectedDay(today.key)
          }}>{t('calendarToday')}</button>
        </div>

        <div className="openings-weekdays">
          {(Array.isArray(weekdays) ? weekdays : ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']).map(label =>
            <span key={label}>{label}</span>)}
        </div>

        <QueryState query={query}>
          <div className="openings-grid" role="grid" aria-label={t('openings')}>
            {cells.map((cell, index) => {
              if (!cell) return <div key={`empty-${index}`} className="openings-cell openings-cell-empty" />
              const items = openings.filter(opening => openingCoversDay(opening, cell.key) && opening.active)
              const selected = cell.key === selectedDay
              const isToday = cell.key === today.key
              const hasClosed = items.some(item => item.statut === 'fermee')
              const hasOpen = items.some(item => item.statut === 'ouverte')
              return <button key={cell.key} type="button" role="gridcell" aria-selected={selected}
                className={`openings-cell${selected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}${items.length ? ' has-events' : ''}${hasClosed ? ' has-closed' : ''}${hasOpen ? ' has-open' : ''}`}
                onClick={() => setSelectedDay(cell.key)}
                onDoubleClick={() => mill.permissions.gerer && openCreate(cell.key)}>
                <span className="openings-day-number">{cell.day}</span>
                <span className="openings-day-events">
                  {items.slice(0, 2).map(opening => (
                    <span key={opening.id}
                      className={`openings-chip openings-chip-${opening.statut}`}
                      title={`${t(`statuses.${opening.statut}`)} · ${timeOfDay(opening.debut, language)}–${timeOfDay(opening.fin, language)}`}>
                      <span className="openings-chip-dot" aria-hidden="true" />
                      {timeOfDay(opening.debut, language)}–{timeOfDay(opening.fin, language)}
                    </span>
                  ))}
                  {items.length > 2 && <span className="openings-chip-more">+{items.length - 2}</span>}
                </span>
              </button>
            })}
          </div>
        </QueryState>
      </div>

      <aside className="openings-day-panel" aria-live="polite">
        <div className="openings-day-panel-head">
          <p className="openings-day-kicker">{t('openingsAgenda')}</p>
          <h3>{new Intl.DateTimeFormat(language === 'ar' ? 'ar-TN' : language === 'en' ? 'en-GB' : 'fr-TN', {
            timeZone: 'Africa/Tunis', weekday: 'long', day: 'numeric', month: 'long',
          }).format(new Date(`${selectedDay}T12:00:00+01:00`))}</h3>
        </div>
        {dayOpenings.length === 0
          ? <div className="openings-day-empty">
              <Icon name="calendar" />
              <p>{t('noOpeningsDay')}</p>
            </div>
          : <ul className="openings-day-list">
              {dayOpenings.map(opening => (
                <li key={opening.id} className={`openings-day-item openings-day-item-${opening.statut}${opening.active ? '' : ' is-inactive'}`}>
                  <div className={`openings-day-rail openings-day-rail-${opening.statut}`} aria-hidden="true" />
                  <div className="openings-day-item-main">
                    <div className="openings-day-item-top">
                      <span className={`mill-online-status mill-online-status--${opening.statut === 'ouverte' ? 'active' : 'suspendue'}`}>
                        <span className="mill-online-dot" aria-hidden="true" />
                        <span>{t(`statuses.${opening.statut}`)}</span>
                      </span>
                      <span className="openings-day-active-pill">{t(opening.active ? 'active' : 'inactive')}</span>
                    </div>
                    <p className="openings-day-time">
                      <Icon name="clock" />
                      <span>{timeOfDay(opening.debut, language)} – {timeOfDay(opening.fin, language)}</span>
                    </p>
                    {opening.motif && <p className="openings-day-motif">{opening.motif}</p>}
                  </div>
                  {mill.permissions.gerer && <button type="button" className="icon-button confirm-button"
                    aria-label={t('editOpening')} onClick={() => openEdit(opening)}>
                    <Icon name="edit" />
                  </button>}
                </li>
              ))}
            </ul>}
      </aside>
    </div>

    <dialog ref={dialogRef} className="agents-dialog mills-dialog lines-dialog"
      aria-labelledby="opening-form-title"
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {dialog && mill.permissions.gerer && <div className="agents-dialog-body mills-dialog-body">
        <MillDialogHead titleId="opening-form-title"
          title={t(dialog.type === 'edit' ? 'editOpening' : 'newOpening')}
          icon={dialog.type === 'edit' ? 'edit' : 'plus'}
          note={t('openingHelp')}
          onClose={closeDialog} />
        <ResourceForm key={formKey}
          title={t(dialog.type === 'edit' ? 'editOpening' : 'newOpening')}
          fields={[
            { name: 'debut', label: t('start'), type: 'datetime', required: true,
              value: current ? isoToTunisInput(current.debut) : `${createDay}T09:00` },
            { name: 'fin', label: t('end'), type: 'datetime', required: true,
              value: current ? isoToTunisInput(current.fin) : `${createDay}T18:00` },
            { name: 'statut', label: t('status'), type: 'select', value: current?.statut ?? 'ouverte',
              choices: ['ouverte', 'fermee'].map(value => ({ value, label: t(`statuses.${value}`) })) },
            { name: 'motif', label: t('reason'), type: 'textarea', maxLength: 255, value: current?.motif },
            ...(current ? [{ name: 'active', label: t('active'), type: 'checkbox' as const, value: current.active }] : []),
          ]}
          save={body => saveOpening(mill.id, body, current?.id)}
          onSaved={closeDialog} />
      </div>}
    </dialog>
  </section>
}

function IncidentsPanel({ line, mill, compact = false }: { line: Line; mill: ManagedMill; compact?: boolean }) {
  const { t, i18n } = useTranslation('workspace')
  const [page, setPage] = useState(1)
  const [creating, setCreating] = useState(false)
  const [action, setAction] = useState<{ id: number; kind: 'prolonger' | 'resoudre' | 'annuler'; end: string } | null>(null)
  const query = usePrivateQuery(['incidents', line.id, page], signal => getIncidents(line.id, page, signal))
  return <section className={compact ? 'lines-incident-list' : 'subpanel'}>
    <h3>{t('incidentsFor', { name: line.nom })}</h3>
    {!compact && (mill.permissions.signaler_panne || mill.permissions.gerer) && (
      <button type="button" className="primary-button" onClick={() => setCreating(!creating)}>{t('newIncident')}</button>
    )}
    {!compact && creating && <ResourceForm title={t('newIncident')} note={t('incidentHelp')} fields={[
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
  const { t, i18n } = useTranslation(['workspace', 'common'])
  const [page, setPage] = useState(1)
  const [formKey, setFormKey] = useState(0)
  const [attachOpen, setAttachOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const members = usePrivateQuery(['members', mill.id, page], signal => getMembers(mill.id, page, signal))
  const agents = usePrivateQuery(['assignable-agents', mill.id], signal => getAssignableAgents(mill.id, signal))
  const activeMembers = (members.data?.results ?? []).filter(member => member.active)
  const agentChoices = (agents.data?.results ?? []).map(agent => ({
    value: String(agent.id),
    label: agent.deja_habilite ? t('agentAlreadyLinked', { name: agent.username }) : agent.username,
  }))
  const language = i18n.resolvedLanguage ?? 'fr'
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (attachOpen) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [attachOpen])
  const closeDialog = () => setAttachOpen(false)

  return <section className="team-workspace">
    <header className="team-toolbar">
      <div>
        <h2>{t('team')}</h2>
        <p className="dashboard-intro">{t('memberHelp')}</p>
      </div>
      <button type="button" className="primary-button mills-add-button"
        onClick={() => { setFormKey(key => key + 1); setAttachOpen(true) }}>
        <Icon name="plus" />
        <span>{t('grantMember')}</span>
      </button>
    </header>

    <div className="team-panel">
      <div className="team-panel-body">
        <h3 id="linked-agents-heading" className="sr-only">{t('linkedAgents')}</h3>
        <QueryState query={members}>
          {activeMembers.length === 0
            ? <p className="empty-state">{t('noMembers')}</p>
            : <div className="table-scroll team-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('selectAgent')}</th>
                      <th scope="col">{t('localRole')}</th>
                      <th scope="col">{t('status')}</th>
                      <th scope="col">{t('canReport')}</th>
                      <th scope="col"><span className="sr-only">{t('lineActions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeMembers.map(member => (
                      <tr key={member.id}>
                        <td><span className="team-agent-name">{member.utilisateur_nom}</span></td>
                        <td><span className="agents-role-pill">{t(`roles.${member.role_local}`)}</span></td>
                        <td>
                          <span className={`mill-online-status mill-online-status--${member.active ? 'active' : 'brouillon'}`}>
                            <span className="mill-online-dot" aria-hidden="true" />
                            <span>{t(member.active ? 'active' : 'inactive')}</span>
                          </span>
                        </td>
                        <td>{t(member.peut_signaler_panne ? 'canReport' : 'cannotReport')}</td>
                        <td className="team-table-actions">
                          <div className="team-row-actions">
                            <ActionButton
                              className="icon-button danger-button"
                              action={() => revokeMember(mill.id, member.utilisateur_id)}>
                              <Icon name="trash" />
                              <span className="sr-only">{t('revokeMember')}</span>
                            </ActionButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </QueryState>
      </div>
      <div className="team-pagination">
        <p className="team-pagination-count">
          {t('total', { amount: number(members.data?.count ?? 0, language) })}
        </p>
        <Pager data={members.data} page={page} setPage={setPage} busy={members.isFetching} always />
      </div>
    </div>

    <dialog ref={dialogRef} className="agents-dialog mills-dialog lines-dialog"
      aria-labelledby="team-attach-title"
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {attachOpen && (
        <div className="agents-dialog-body mills-dialog-body">
          <MillDialogHead titleId="team-attach-title" title={t('grantMember')} icon="plus"
            note={t('memberHelp')} onClose={closeDialog} />
          <QueryState query={agents}>
            {agentChoices.length === 0
              ? <p className="field-hint">{t('noAssignableAgents')}</p>
              : <ResourceForm key={`${mill.id}-${formKey}-${agentChoices.map(choice => choice.value).join('-')}`}
                title={t('grantMember')} fields={[
                  { name: 'utilisateur_id', label: t('selectAgent'), type: 'select', required: true, asInteger: true,
                    value: agentChoices[0]?.value, choices: agentChoices },
                  { name: 'role_local', label: t('localRole'), type: 'select', value: 'agent',
                    choices: ['agent', 'gestionnaire'].map(value => ({ value, label: t(`roles.${value}`) })) },
                  { name: 'peut_signaler_panne', label: t('canReport'), type: 'checkbox', value: true },
                ]} save={body => saveMember(mill.id, body)} onSaved={() => {
                  setFormKey(key => key + 1)
                  closeDialog()
                }} />}
          </QueryState>
        </div>
      )}
    </dialog>
  </section>
}

type AgentDialogMode = { type: 'create' } | { type: 'details'; agent: AgentAccount } | { type: 'edit'; agent: AgentAccount }

export function AgentsWorkspacePage() { return <AccountGate owner><AgentsWorkspace /></AccountGate> }
function AgentsWorkspace() {
  const { t, i18n } = useTranslation(['workspace', 'auth', 'common'])
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const [formKey, setFormKey] = useState(0)
  const [dialog, setDialog] = useState<AgentDialogMode | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const owner = user?.role === 'proprietaire' || user?.role === 'admin' || user?.is_administrator
  const query = usePrivateQuery(['agent-accounts', page], signal => getAgentAccounts(page, signal), !!owner)
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (dialog) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [dialog])
  if (!owner) return <main className="workspace-page"><StatusPage code={403} /></main>
  const closeDialog = () => setDialog(null)
  return <main className="workspace-page agents-workspace">
    <header className="agents-toolbar">
      <div>
        <h1>{t('agentsPageTitle')}</h1>
        <p className="dashboard-intro">{t('agentsPageHelp')}</p>
      </div>
      <button type="button" className="primary-button agents-add-button"
        onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'create' }) }}>
        <Icon name="plus" />
        <span>{t('addAgent')}</span>
      </button>
    </header>
    <section className="agents-panel" aria-labelledby="agents-list-heading">
      <h2 id="agents-list-heading" className="sr-only">{t('agentsDirectory')}</h2>
      <div className="agents-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t('noAgentAccounts')}</p>
            : <div className="table-scroll agents-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('agentUsername')}</th>
                      <th scope="col">{t('auth:email')}</th>
                      <th scope="col">{t('auth:firstName')}</th>
                      <th scope="col">{t('auth:lastName')}</th>
                      <th scope="col">{t('role')}</th>
                      <th scope="col"><span className="sr-only">{t('agentActions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data?.results.map(agent => (
                      <tr key={agent.id}>
                        <td>{agent.username}</td>
                        <td dir="ltr">{agent.email}</td>
                        <td>{agent.first_name || '—'}</td>
                        <td>{agent.last_name || '—'}</td>
                        <td><span className="agents-role-pill">{t('roles.agent')}</span></td>
                        <td className="agents-table-actions">
                          <div className="agents-row-actions">
                            <button type="button" className="icon-button" aria-label={t('viewAgent')}
                              onClick={() => setDialog({ type: 'details', agent })}>
                              <Icon name="eye" />
                            </button>
                            <button type="button" className="icon-button" aria-label={t('editAgent')}
                              onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'edit', agent }) }}>
                              <Icon name="edit" />
                            </button>
                            <DeleteAgentButton agent={agent} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
        </QueryState>
      </div>
      <div className="agents-pagination">
        <p className="agents-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, i18n.resolvedLanguage ?? 'fr') })}
        </p>
        <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </section>
    <dialog ref={dialogRef} className="agents-dialog"
      aria-labelledby={dialog?.type === 'details' ? 'agent-details-title' : 'agent-form-title'}
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {dialog?.type === 'create' && <AgentAccountForm key={formKey} mode="create" onClose={closeDialog}
        onSaved={closeDialog} />}
      {dialog?.type === 'edit' && <AgentAccountForm key={formKey} mode="edit" agent={dialog.agent}
        onClose={closeDialog} onSaved={closeDialog} />}
      {dialog?.type === 'details' && <AgentDetailsPanel agent={dialog.agent} onClose={closeDialog}
        onEdit={() => { setFormKey(key => key + 1); setDialog({ type: 'edit', agent: dialog.agent }) }} />}
    </dialog>
  </main>
}

function AgentDetailsPanel({ agent, onClose, onEdit }: {
  agent: AgentAccount; onClose: () => void; onEdit: () => void
}) {
  const { t } = useTranslation(['workspace', 'auth', 'common'])
  const rows = [
    [t('agentUsername'), agent.username],
    [t('auth:email'), agent.email],
    [t('auth:phone'), agent.phone_number || t('noPhone')],
    [t('auth:firstName'), agent.first_name || '—'],
    [t('auth:lastName'), agent.last_name || '—'],
    [t('role'), t('roles.agent')],
  ] as const
  return <div className="agents-dialog-body">
    <div className="agents-dialog-head">
      <div className="agents-dialog-title">
        <span className="agents-dialog-badge" aria-hidden="true"><Icon name="eye" /></span>
        <div>
          <h2 id="agent-details-title">{t('agentDetails')}</h2>
          <p>{t('agentDetailsHelp')}</p>
        </div>
      </div>
      <div className="agents-dialog-ornament" aria-hidden="true"><Icon name="leaf" /></div>
      <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
    <dl className="agents-details-grid">
      {rows.map(([label, value]) => <div key={label}>
        <dt>{label}</dt>
        <dd dir={label === t('auth:email') || label === t('auth:phone') ? 'ltr' : undefined}>{value}</dd>
      </div>)}
    </dl>
    <div className="agents-dialog-actions">
      <button type="button" className="primary-button agents-save-button" onClick={onEdit}>
        <Icon name="edit" />
        <span>{t('editAgent')}</span>
      </button>
    </div>
  </div>
}

function AgentAccountForm({ mode, agent, onClose, onSaved }: {
  mode: 'create' | 'edit'; agent?: AgentAccount; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation(['workspace', 'auth', 'common', 'portal'])
  const [showPassword, setShowPassword] = useState(false)
  const [values, setValues] = useState({
    username: agent?.username ?? '',
    email: agent?.email ?? '',
    password: '',
    phone_number: agent?.phone_number ?? '',
    first_name: agent?.first_name ?? '',
    last_name: agent?.last_name ?? '',
  })
  const mutation = useWorkspaceMutation(async body => {
    if (mode === 'create') return createAgentAccount(body)
    const payload = { ...body }
    if (!String(payload.password ?? '')) delete payload.password
    return updateAgentAccount(agent!.id, payload)
  }, onSaved)
  function update(field: keyof typeof values, value: string) {
    setValues(current => ({ ...current, [field]: value }))
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    mutation.mutate({
      username: values.username.trim(),
      email: values.email.trim(),
      password: values.password,
      phone_number: values.phone_number.trim(),
      first_name: values.first_name.trim(),
      last_name: values.last_name.trim(),
    })
  }
  return <form className="agents-dialog-body" onSubmit={submit} aria-label={t(mode === 'create' ? 'createAgent' : 'editAgent')}>
    <div className="agents-dialog-head">
      <div className="agents-dialog-title">
        <span className="agents-dialog-badge" aria-hidden="true">
          <Icon name={mode === 'create' ? 'user' : 'edit'} />
          {mode === 'create' && <Icon name="plus" />}
        </span>
        <div>
          <h2 id="agent-form-title">{t(mode === 'create' ? 'createAgent' : 'editAgent')}</h2>
          <p>{t(mode === 'create' ? 'createAgentHelp' : 'editAgentHelp')}</p>
        </div>
      </div>
      <div className="agents-dialog-ornament" aria-hidden="true"><Icon name="leaf" /></div>
      <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
    <div className="agents-form-grid">
      <label className="agents-field">
        <span>{t('agentUsername')}</span>
        <span className="agents-input">
          <Icon name="user" />
          <input required maxLength={150} autoComplete="username" value={values.username}
            onChange={event => update('username', event.target.value)} />
        </span>
      </label>
      <label className="agents-field">
        <span>{t('auth:email')}</span>
        <span className="agents-input">
          <Icon name="mail" />
          <input required type="email" maxLength={254} autoComplete="email" dir="ltr" value={values.email}
            onChange={event => update('email', event.target.value)} />
        </span>
      </label>
      <label className="agents-field">
        <span>{mode === 'create' ? t('auth:password') : t('passwordOptional')}</span>
        <span className="agents-input agents-input-password">
          <Icon name="lock" />
          <input required={mode === 'create'} type={showPassword ? 'text' : 'password'} maxLength={128}
            autoComplete="new-password" dir="ltr" value={values.password}
            onChange={event => update('password', event.target.value)} />
          <button type="button" className="icon-button" aria-pressed={showPassword}
            aria-label={t(showPassword ? 'portal:hidePassword' : 'portal:showPassword')}
            onClick={() => setShowPassword(value => !value)}>
            <Icon name={showPassword ? 'eyeOff' : 'eye'} />
          </button>
        </span>
      </label>
      <label className="agents-field">
        <span>{t('auth:phone')}</span>
        <span className="agents-input">
          <Icon name="phone" />
          <input maxLength={20} autoComplete="tel" dir="ltr" value={values.phone_number}
            onChange={event => update('phone_number', event.target.value)} />
        </span>
      </label>
      <label className="agents-field">
        <span>{t('auth:firstName')}</span>
        <span className="agents-input">
          <Icon name="user" />
          <input maxLength={150} autoComplete="given-name" value={values.first_name}
            onChange={event => update('first_name', event.target.value)} />
        </span>
      </label>
      <label className="agents-field">
        <span>{t('auth:lastName')}</span>
        <span className="agents-input">
          <Icon name="user" />
          <input maxLength={150} autoComplete="family-name" value={values.last_name}
            onChange={event => update('last_name', event.target.value)} />
        </span>
      </label>
    </div>
    {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
    <div className="agents-dialog-actions">
      <button type="submit" className="primary-button agents-save-button" disabled={mutation.isPending}>
        <Icon name="check" />
        <span>{mutation.isPending ? t('common:loading') : t('save')}</span>
      </button>
    </div>
  </form>
}

function DeleteAgentButton({ agent }: { agent: AgentAccount }) {
  const { t } = useTranslation('workspace')
  const [confirming, setConfirming] = useState(false)
  const mutation = useWorkspaceMutation(() => deactivateAgentAccount(agent.id), () => setConfirming(false))
  if (!confirming) {
    return <button type="button" className="icon-button danger-button" aria-label={t('deleteAgent')}
      onClick={() => setConfirming(true)}>
      <Icon name="trash" />
    </button>
  }
  return <span className="agents-delete-confirm">
    <button type="button" className="icon-button confirm-button" aria-label={t('confirmDeleteAgent')}
      disabled={mutation.isPending} onClick={() => mutation.mutate(undefined)}>
      <Icon name="check" />
    </button>
    <button type="button" className="icon-button" aria-label={t('cancelDeleteAgent')}
      disabled={mutation.isPending} onClick={() => setConfirming(false)}>
      <Icon name="close" />
    </button>
  </span>
}
