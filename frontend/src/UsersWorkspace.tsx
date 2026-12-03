import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { StatusPage } from './app/Access'
import { useAuth } from './Auth'
import { number } from './format'
import { dashboardRole } from './features/auth/access'
import type { UserProfile } from './types'
import { Icon, type IconName } from './Visuals'
import {
  createUser, deactivateUser, deleteUser, getUsers, reactivateUser, updateUser,
} from './workspaceApi'
import { AccountGate, Pager, QueryState, usePrivateQuery, useWorkspaceMutation } from './workspace'

const ADMIN_ROLES: UserProfile['role'][] = ['agriculteur', 'proprietaire', 'agent', 'admin']

type ConfirmAction = 'deactivate' | 'reactivate' | 'delete'

type DialogMode =
  | { type: 'create' }
  | { type: 'edit'; person: UserProfile }
  | { type: 'details'; person: UserProfile }
  | { type: 'confirm'; action: ConfirmAction; person: UserProfile }

export function UsersWorkspacePage({ archives = false }: { archives?: boolean }) {
  return <AccountGate admin><UsersWorkspace archives={archives} /></AccountGate>
}

function UsersWorkspace({ archives }: { archives: boolean }) {
  const { t, i18n } = useTranslation(['workspace', 'auth', 'common'])
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const [formKey, setFormKey] = useState(0)
  const [dialog, setDialog] = useState<DialogMode | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const admin = dashboardRole(user!) === 'admin'
  const query = usePrivateQuery(['admin-users', archives, page], signal => getUsers(page, signal, archives), admin)

  useEffect(() => { setPage(1) }, [archives])
  useEffect(() => {
    const node = dialogRef.current
    if (!node) return
    if (dialog) {
      if (!node.open) node.showModal()
    } else if (node.open) node.close()
  }, [dialog])

  if (!admin) return <main className="workspace-page"><StatusPage code={403} /></main>
  const closeDialog = () => setDialog(null)

  return <main className="workspace-page agents-workspace">
    <header className="agents-toolbar">
      <div>
        <h1>{t(archives ? 'usersArchiveTitle' : 'usersPageTitle')}</h1>
        <p className="dashboard-intro">{t(archives ? 'usersArchiveHelp' : 'usersPageHelp')}</p>
      </div>
      {!archives && <button type="button" className="primary-button agents-add-button"
        onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'create' }) }}>
        <Icon name="plus" />
        <span>{t('createUser')}</span>
      </button>}
    </header>
    <section className="agents-panel" aria-labelledby="users-list-heading">
      <h2 id="users-list-heading" className="sr-only">{t(archives ? 'usersArchiveTitle' : 'users')}</h2>
      <div className="agents-panel-body">
        <QueryState query={query}>
          {query.data?.results.length === 0
            ? <p className="empty-state">{t(archives ? 'noArchivedUsers' : 'noUsers')}</p>
            : <div className="table-scroll agents-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{t('username')}</th>
                      <th scope="col">{t('auth:email')}</th>
                      <th scope="col">{t('auth:firstName')}</th>
                      <th scope="col">{t('auth:lastName')}</th>
                      <th scope="col">{t('role')}</th>
                      <th scope="col"><span className="sr-only">{t('userActions')}</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data?.results.map(person => (
                      <tr key={person.id}>
                        <td>{person.username}</td>
                        <td dir="ltr">{person.email}</td>
                        <td>{person.first_name || '—'}</td>
                        <td>{person.last_name || '—'}</td>
                        <td><span className="agents-role-pill">{t(`roles.${person.role}`)}</span></td>
                        <td className="agents-table-actions">
                          <div className="agents-row-actions">
                            <button type="button" className="icon-button" aria-label={t('viewUser')}
                              onClick={() => setDialog({ type: 'details', person })}>
                              <Icon name="eye" />
                            </button>
                            {!archives && <button type="button" className="icon-button" aria-label={t('editUser')}
                              onClick={() => { setFormKey(key => key + 1); setDialog({ type: 'edit', person }) }}>
                              <Icon name="edit" />
                            </button>}
                            {!archives && (
                              <button type="button" className="icon-button" aria-label={t('deactivateUser')}
                                onClick={() => setDialog({ type: 'confirm', action: 'deactivate', person })}>
                                <Icon name="archive" />
                              </button>
                            )}
                            {archives && (
                              <>
                                <button type="button" className="icon-button" aria-label={t('reactivateUser')}
                                  onClick={() => setDialog({ type: 'confirm', action: 'reactivate', person })}>
                                  <Icon name="restore" />
                                </button>
                                <button type="button" className="icon-button danger-button" aria-label={t('deleteUser')}
                                  onClick={() => setDialog({ type: 'confirm', action: 'delete', person })}>
                                  <Icon name="trash" />
                                </button>
                              </>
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
      <div className="agents-pagination">
        <p className="agents-pagination-count">
          {t('total', { amount: number(query.data?.count ?? 0, i18n.resolvedLanguage ?? 'fr') })}
        </p>
        <Pager data={query.data} page={page} setPage={setPage} busy={query.isFetching} always />
      </div>
    </section>
    <dialog ref={dialogRef} className={`agents-dialog${dialog?.type === 'confirm' ? ' users-alert-dialog' : ''}`}
      aria-labelledby={
        dialog?.type === 'details' ? 'user-details-title'
          : dialog?.type === 'confirm' ? 'user-alert-title'
            : 'user-form-title'
      }
      onClose={closeDialog}
      onCancel={event => { event.preventDefault(); closeDialog() }}>
      {dialog?.type === 'create' && <UserAccountForm key={formKey} mode="create" onClose={closeDialog} onSaved={closeDialog} />}
      {dialog?.type === 'edit' && <UserAccountForm key={formKey} mode="edit" person={dialog.person}
        onClose={closeDialog} onSaved={closeDialog} />}
      {dialog?.type === 'details' && <UserDetailsPanel person={dialog.person} onClose={closeDialog}
        onEdit={archives ? undefined : () => { setFormKey(key => key + 1); setDialog({ type: 'edit', person: dialog.person }) }} />}
      {dialog?.type === 'confirm' && <UserActionAlert
        action={dialog.action}
        person={dialog.person}
        onClose={closeDialog}
        onDone={closeDialog}
      />}
    </dialog>
  </main>
}

function confirmMeta(action: ConfirmAction): {
  icon: IconName; titleKey: string; bodyKey: string; confirmKey: string; danger?: boolean
} {
  if (action === 'deactivate') {
    return {
      icon: 'archive',
      titleKey: 'deactivateUser',
      bodyKey: 'deactivateUserAlert',
      confirmKey: 'confirmDeactivateUser',
    }
  }
  if (action === 'reactivate') {
    return {
      icon: 'restore',
      titleKey: 'reactivateUser',
      bodyKey: 'reactivateUserAlert',
      confirmKey: 'confirmReactivateUser',
    }
  }
  return {
    icon: 'alert',
    titleKey: 'deleteUser',
    bodyKey: 'deleteUserAlert',
    confirmKey: 'confirmDeleteUser',
    danger: true,
  }
}

function UserActionAlert({ action, person, onClose, onDone }: {
  action: ConfirmAction; person: UserProfile; onClose: () => void; onDone: () => void
}) {
  const { t } = useTranslation(['workspace', 'common'])
  const meta = confirmMeta(action)
  const mutation = useWorkspaceMutation(async () => {
    if (action === 'deactivate') return deactivateUser(person.id)
    if (action === 'reactivate') return reactivateUser(person.id)
    return deleteUser(person.id)
  }, onDone)
  return <div className="agents-dialog-body users-alert-body" role="alertdialog"
    aria-labelledby="user-alert-title" aria-describedby="user-alert-body">
    <div className="agents-dialog-head">
      <div className="agents-dialog-title">
        <span className={`agents-dialog-badge${meta.danger ? ' users-alert-badge-danger' : ' users-alert-badge'}`} aria-hidden="true">
          <Icon name={meta.icon} />
        </span>
        <div>
          <h2 id="user-alert-title">{t(meta.titleKey)}</h2>
          <p id="user-alert-body">{t(meta.bodyKey, { name: person.username })}</p>
        </div>
      </div>
      <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
    {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
    <div className="agents-dialog-actions users-alert-actions">
      <button type="button"
        className={`primary-button agents-save-button${meta.danger ? ' users-alert-danger' : ''}`}
        disabled={mutation.isPending}
        onClick={() => mutation.mutate(undefined)}>
        <Icon name={meta.icon} />
        <span>{mutation.isPending ? t('common:loading') : t(meta.confirmKey)}</span>
      </button>
    </div>
  </div>
}

function UserDetailsPanel({ person, onClose, onEdit }: {
  person: UserProfile; onClose: () => void; onEdit?: () => void
}) {
  const { t } = useTranslation(['workspace', 'auth', 'common'])
  const rows = [
    [t('username'), person.username],
    [t('auth:email'), person.email],
    [t('auth:phone'), person.phone_number || t('noPhone')],
    [t('auth:firstName'), person.first_name || '—'],
    [t('auth:lastName'), person.last_name || '—'],
    [t('role'), t(`roles.${person.role}`)],
    [t('accountLanguage'), ({ fr: 'Français', ar: 'العربية', en: 'English' })[person.preferred_language]],
  ] as const
  return <div className="agents-dialog-body">
    <div className="agents-dialog-head">
      <div className="agents-dialog-title">
        <span className="agents-dialog-badge" aria-hidden="true"><Icon name="eye" /></span>
        <div>
          <h2 id="user-details-title">{t('userDetails')}</h2>
          <p>{t('userDetailsHelp')}</p>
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
    {onEdit && <div className="agents-dialog-actions">
      <button type="button" className="primary-button agents-save-button" onClick={onEdit}>
        <Icon name="edit" />
        <span>{t('editUser')}</span>
      </button>
    </div>}
  </div>
}

function UserAccountForm({ mode, person, onClose, onSaved }: {
  mode: 'create' | 'edit'; person?: UserProfile; onClose: () => void; onSaved: () => void
}) {
  const { t } = useTranslation(['workspace', 'auth', 'common', 'portal'])
  const [showPassword, setShowPassword] = useState(false)
  const [values, setValues] = useState({
    username: person?.username ?? '',
    email: person?.email ?? '',
    password: '',
    role: (person?.role ?? 'agriculteur') as UserProfile['role'],
    phone_number: person?.phone_number ?? '',
    first_name: person?.first_name ?? '',
    last_name: person?.last_name ?? '',
    preferred_language: (person?.preferred_language ?? 'fr') as UserProfile['preferred_language'],
  })
  const mutation = useWorkspaceMutation(async body => {
    if (mode === 'create') return createUser(body)
    const payload = { ...body }
    if (!String(payload.password ?? '')) delete payload.password
    return updateUser(person!.id, payload)
  }, onSaved)
  function update<K extends keyof typeof values>(field: K, value: (typeof values)[K]) {
    setValues(current => ({ ...current, [field]: value }))
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const body: Record<string, string> = {
      username: values.username.trim(),
      email: values.email.trim(),
      role: values.role,
      phone_number: values.phone_number.trim(),
      first_name: values.first_name.trim(),
      last_name: values.last_name.trim(),
      preferred_language: values.preferred_language,
    }
    if (mode === 'edit' && values.password) body.password = values.password
    mutation.mutate(body)
  }
  return <form className="agents-dialog-body" onSubmit={submit} aria-label={t(mode === 'create' ? 'createUser' : 'editUser')}>
    <div className="agents-dialog-head">
      <div className="agents-dialog-title">
        <span className="agents-dialog-badge" aria-hidden="true">
          <Icon name={mode === 'create' ? 'userPlus' : 'edit'} />
          {mode === 'create' && <Icon name="plus" />}
        </span>
        <div>
          <h2 id="user-form-title">{t(mode === 'create' ? 'createUser' : 'editUser')}</h2>
          <p>{t(mode === 'create' ? 'createUserHelp' : 'editUserHelp')}</p>
        </div>
      </div>
      <div className="agents-dialog-ornament" aria-hidden="true"><Icon name="leaf" /></div>
      <button type="button" className="icon-button agents-dialog-close" aria-label={t('common:close')} onClick={onClose}>
        <Icon name="close" />
      </button>
    </div>
    <div className="agents-form-grid">
      <label className="agents-field">
        <span>{t('username')}</span>
        <span className="agents-input">
          <Icon name="user" />
          <input required maxLength={150} autoComplete="off" value={values.username}
            onChange={event => update('username', event.target.value)} />
        </span>
      </label>
      <label className="agents-field">
        <span>{t('auth:email')}</span>
        <span className="agents-input">
          <Icon name="mail" />
          <input required type="email" maxLength={254} autoComplete="off" dir="ltr" value={values.email}
            onChange={event => update('email', event.target.value)} />
        </span>
      </label>
      {mode === 'edit' && <label className="agents-field">
        <span>{t('passwordOptional')}</span>
        <span className="agents-input agents-input-password">
          <Icon name="lock" />
          <input type={showPassword ? 'text' : 'password'} maxLength={128}
            autoComplete="new-password" dir="ltr" value={values.password}
            onChange={event => update('password', event.target.value)} />
          <button type="button" className="icon-button" aria-pressed={showPassword}
            aria-label={t(showPassword ? 'portal:hidePassword' : 'portal:showPassword')}
            onClick={() => setShowPassword(value => !value)}>
            <Icon name={showPassword ? 'eyeOff' : 'eye'} />
          </button>
        </span>
      </label>}
      <label className="agents-field">
        <span>{t('role')}</span>
        <span className="agents-input">
          <Icon name="users" />
          <select required value={values.role} onChange={event => update('role', event.target.value as UserProfile['role'])}>
            {ADMIN_ROLES.map(role => <option key={role} value={role}>{t(`roles.${role}`)}</option>)}
          </select>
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
        <span>{t('accountLanguage')}</span>
        <span className="agents-input">
          <Icon name="globe" />
          <select value={values.preferred_language}
            onChange={event => update('preferred_language', event.target.value as UserProfile['preferred_language'])}>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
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
