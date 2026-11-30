import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { changePassword, updateProfile } from './api'
import { useAuth } from './Auth'
import { dashboardRole, displayInitials, displayName } from './features/auth/access'
import { Icon } from './Visuals'
import type { UserProfile } from './types'

function LoginRequired() {
  const { t } = useTranslation('auth')
  const { openLogin, pending } = useAuth()
  return <main className="account-page"><p>{t('loginRequired')}</p>
    <button type="button" className="primary-button" disabled={pending} onClick={() => openLogin()}>{t('login')}</button></main>
}

export function ProfilePage() {
  const { user } = useAuth()
  return user ? <ProfileForm key={user.id} user={user} /> : <LoginRequired />
}

function ProfileForm({ user }: { user: UserProfile }) {
  const { t, i18n } = useTranslation(['auth', 'workspace', 'portal'])
  const { refresh } = useAuth()
  const [email, setEmail] = useState(user.email)
  const [firstName, setFirstName] = useState(user.first_name)
  const [lastName, setLastName] = useState(user.last_name)
  const [phone, setPhone] = useState(user.phone_number)
  const [language, setLanguage] = useState(user.preferred_language)
  const mutation = useMutation({ retry: false, mutationFn: () => updateProfile({
    email, first_name: firstName, last_name: lastName, phone_number: phone, preferred_language: language,
  }), onSuccess: result => { refresh(); void i18n.changeLanguage(result.preferred_language) } })
  function submit(event: FormEvent) { event.preventDefault(); mutation.mutate() }

  const role = dashboardRole(user)
  const name = displayName(user)

  return <main className="profile-page">
    <header className="profile-hero">
      <span className="profile-avatar" aria-hidden="true">{displayInitials(user)}</span>
      <div className="profile-hero-copy">
        <p className="eyebrow">{t('account')}</p>
        <h1>{t('profile')}</h1>
        <p className="profile-hero-name">{name}</p>
        <p className="dashboard-intro">{t('profileIntro')}</p>
        <div className="profile-meta">
          <span className="profile-meta-pill">{t(`workspace:roles.${role}`)}</span>
        </div>
      </div>
    </header>

    <div className="profile-panels">
      <section className="profile-panel" aria-labelledby="profile-details-heading">
        <div className="profile-panel-head">
          <span className="profile-panel-icon" aria-hidden="true"><Icon name="users" /></span>
          <div>
            <h2 id="profile-details-heading">{t('profileDetails')}</h2>
            <p>{t('profileDetailsHelp')}</p>
          </div>
        </div>
        <form className="profile-form" onSubmit={submit}>
          <div className="profile-field-grid">
            <label htmlFor="profile-first">{t('firstName')}
              <input id="profile-first" maxLength={150} autoComplete="given-name" value={firstName} onChange={event => setFirstName(event.target.value)} />
            </label>
            <label htmlFor="profile-last">{t('lastName')}
              <input id="profile-last" maxLength={150} autoComplete="family-name" value={lastName} onChange={event => setLastName(event.target.value)} />
            </label>
          </div>
          <label htmlFor="profile-email">{t('email')}
            <input id="profile-email" type="email" required maxLength={254} dir="ltr" autoComplete="email"
              value={email} onChange={event => setEmail(event.target.value)} />
          </label>
          <label htmlFor="profile-phone">{t('phone')}
            <input id="profile-phone" type="tel" maxLength={20} dir="ltr" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} />
          </label>
          <label htmlFor="profile-language">{t('preferredLanguage')}
            <select id="profile-language" value={language} onChange={event => setLanguage(event.target.value as UserProfile['preferred_language'])}>
              <option value="fr">Français</option><option value="ar">العربية</option><option value="en">English</option>
            </select>
          </label>
          {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
          {mutation.isSuccess && <p role="status" className="profile-status">{t('profileSaved')}</p>}
          <button className="primary-button" disabled={mutation.isPending}>{t('save')}</button>
        </form>
      </section>

      <PasswordForm />
    </div>
  </main>
}

function PasswordForm() {
  const { t } = useTranslation(['portal', 'auth'])
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [invalid, setInvalid] = useState(false)
  const mutation = useMutation({ retry: false, mutationFn: () => changePassword(current, password),
    onSuccess: () => { setCurrent(''); setPassword(''); setConfirmation('') } })
  return <section className="profile-panel profile-panel-security" aria-labelledby="profile-security-heading">
    <div className="profile-panel-head">
      <span className="profile-panel-icon" aria-hidden="true"><Icon name="settings" /></span>
      <div>
        <h2 id="profile-security-heading">{t('auth:profileSecurity')}</h2>
        <p>{t('auth:profileSecurityHelp')}</p>
      </div>
    </div>
    <form className="profile-form" aria-label={t('changePassword')}
      onSubmit={event => { event.preventDefault(); setInvalid(password !== confirmation); if (password === confirmation) mutation.mutate() }}>
      <label htmlFor="current-password">{t('currentPassword')}
        <input id="current-password" type="password" autoComplete="current-password" maxLength={128} required value={current} onChange={event => setCurrent(event.target.value)} />
      </label>
      <label htmlFor="new-password">{t('newPassword')}
        <input id="new-password" type="password" autoComplete="new-password" maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} />
      </label>
      <label htmlFor="confirm-password">{t('confirmPassword')}
        <input id="confirm-password" type="password" autoComplete="new-password" maxLength={128} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
      </label>
      {invalid && <p role="alert" className="error">{t('passwordMismatch')}</p>}
      {mutation.error && <p role="alert" className="error">{mutation.error.message}</p>}
      {mutation.isSuccess && <p role="status" className="profile-status">{t('passwordChanged')}</p>}
      <button className="primary-button" disabled={mutation.isPending}>{t('changePassword')}</button>
    </form>
  </section>
}
