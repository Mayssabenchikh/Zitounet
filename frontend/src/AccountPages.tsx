import { useState, type FormEvent, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { changePassword, updateProfile } from './api'
import { useAuth } from './Auth'
import { dashboardRole, displayInitials, displayName } from './features/auth/access'
import { Icon, type IconName } from './Visuals'
import type { Session, UserProfile } from './types'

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

function ProfileField({ id, label, icon, children }: {
  id: string; label: string; icon: IconName; children: ReactNode
}) {
  return <label className="profile-field" htmlFor={id}>
    <span className="profile-label">{label}</span>
    <span className="profile-control">
      <Icon name={icon} />
      {children}
    </span>
  </label>
}

function ProfileForm({ user }: { user: UserProfile }) {
  const { t, i18n } = useTranslation(['auth', 'workspace', 'portal'])
  const { acceptSession, refresh } = useAuth()
  const mustChange = Boolean(user.must_change_password)
  const [email, setEmail] = useState(user.email)
  const [firstName, setFirstName] = useState(user.first_name)
  const [lastName, setLastName] = useState(user.last_name)
  const [phone, setPhone] = useState(user.phone_number)
  const [language, setLanguage] = useState(user.preferred_language)
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNext, setShowNext] = useState(false)
  const [invalid, setInvalid] = useState(false)

  const profileMutation = useMutation({ retry: false, mutationFn: () => updateProfile({
    email, first_name: firstName, last_name: lastName, phone_number: phone, preferred_language: language,
  }), onSuccess: result => { refresh(); void i18n.changeLanguage(result.preferred_language) } })
  const passwordMutation = useMutation({
    retry: false,
    mutationFn: () => changePassword(current, password),
    onSuccess: async (session: Session) => {
      setCurrent(''); setPassword(''); setConfirmation('')
      if (session?.user) await acceptSession(session)
      else refresh()
    },
  })

  function submitProfile(event: FormEvent) { event.preventDefault(); profileMutation.mutate() }
  function submitPassword(event: FormEvent) {
    event.preventDefault()
    setInvalid(password !== confirmation)
    if (password === confirmation) passwordMutation.mutate()
  }

  const role = dashboardRole(user)
  const name = displayName(user)

  if (mustChange) {
    return <main className="profile-page is-password-gate">
      <div className="password-gate" aria-labelledby="password-gate-heading">
        <p className="password-gate-brand">ZitouNet</p>
        <div className="password-gate-identity">
          <span className="password-gate-avatar" aria-hidden="true">{displayInitials(user)}</span>
          <div>
            <p className="password-gate-name">{name}</p>
            <p className="password-gate-role">{t(`workspace:roles.${role}`)}</p>
          </div>
        </div>
        <header className="password-gate-intro">
          <h1 id="password-gate-heading">{t('mustChangePasswordTitle')}</h1>
          <p>{t('mustChangePasswordHelp')}</p>
        </header>
        <form className="password-gate-form" onSubmit={submitPassword}>
          <label className="profile-field" htmlFor="current-password">
            <span className="profile-label">{t('portal:currentPassword')}</span>
            <span className="profile-control">
              <input id="current-password" type={showCurrent ? 'text' : 'password'} autoComplete="current-password"
                maxLength={128} required value={current} onChange={event => setCurrent(event.target.value)} />
              <button type="button" className="profile-toggle" aria-pressed={showCurrent}
                aria-label={t(showCurrent ? 'portal:hidePassword' : 'portal:showPassword')}
                onClick={() => setShowCurrent(value => !value)}>
                <Icon name={showCurrent ? 'eyeOff' : 'eye'} />
              </button>
            </span>
          </label>
          <label className="profile-field" htmlFor="new-password">
            <span className="profile-label">{t('portal:newPassword')}</span>
            <span className="profile-control">
              <input id="new-password" type={showNext ? 'text' : 'password'} autoComplete="new-password"
                maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} />
              <button type="button" className="profile-toggle" aria-pressed={showNext}
                aria-label={t(showNext ? 'portal:hidePassword' : 'portal:showPassword')}
                onClick={() => setShowNext(value => !value)}>
                <Icon name={showNext ? 'eyeOff' : 'eye'} />
              </button>
            </span>
            <span className="profile-hint">{t('passwordHelp')}</span>
          </label>
          <label className="profile-field" htmlFor="confirm-password">
            <span className="profile-label">{t('portal:confirmPassword')}</span>
            <span className="profile-control">
              <input id="confirm-password" type={showNext ? 'text' : 'password'} autoComplete="new-password"
                maxLength={128} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
              <button type="button" className="profile-toggle" aria-pressed={showNext}
                aria-label={t(showNext ? 'portal:hidePassword' : 'portal:showPassword')}
                onClick={() => setShowNext(value => !value)}>
                <Icon name={showNext ? 'eyeOff' : 'eye'} />
              </button>
            </span>
          </label>
          {invalid && <p role="alert" className="error">{t('portal:passwordMismatch')}</p>}
          {passwordMutation.error && <p role="alert" className="error">{passwordMutation.error.message}</p>}
          {passwordMutation.isSuccess && <p role="status" className="profile-status">{t('portal:passwordChanged')}</p>}
          <button type="submit" className="password-gate-submit" disabled={passwordMutation.isPending}>
            <span>{t('portal:changePassword')}</span>
          </button>
        </form>
      </div>
    </main>
  }

  return <main className="profile-page">
    <section className="profile-shell" aria-labelledby="profile-heading">
      <header className="profile-head">
        <span className="profile-avatar" aria-hidden="true">{displayInitials(user)}</span>
        <div className="profile-head-copy">
          <p className="profile-kicker">{t('profile')}</p>
          <div className="profile-head-title">
            <h1 id="profile-heading">{name}</h1>
            <span className="profile-role">{t(`workspace:roles.${role}`)}</span>
          </div>
          <p className="profile-desc">{t('profileIntro')}</p>
        </div>
      </header>

      <div className="profile-body">
        <form className="profile-column" onSubmit={submitProfile} aria-labelledby="profile-details-heading">
          <div className="profile-card-head">
            <span className="profile-card-icon" aria-hidden="true"><Icon name="user" /></span>
            <div>
              <h2 id="profile-details-heading">{t('profileDetails')}</h2>
              <p>{t('profileDetailsHelp')}</p>
            </div>
          </div>
          <div className="profile-fields">
            <div className="profile-row">
              <ProfileField id="profile-first" label={t('firstName')} icon="user">
                <input id="profile-first" maxLength={150} autoComplete="given-name" value={firstName}
                  onChange={event => setFirstName(event.target.value)} />
              </ProfileField>
              <ProfileField id="profile-last" label={t('lastName')} icon="user">
                <input id="profile-last" maxLength={150} autoComplete="family-name" value={lastName}
                  onChange={event => setLastName(event.target.value)} />
              </ProfileField>
            </div>
            <ProfileField id="profile-email" label={t('email')} icon="mail">
              <input id="profile-email" type="email" required maxLength={254} dir="ltr" autoComplete="email"
                value={email} onChange={event => setEmail(event.target.value)} />
            </ProfileField>
            <div className="profile-row">
              <ProfileField id="profile-phone" label={t('phone')} icon="phone">
                <input id="profile-phone" type="tel" maxLength={20} dir="ltr" autoComplete="tel" value={phone}
                  onChange={event => setPhone(event.target.value)} />
              </ProfileField>
              <ProfileField id="profile-language" label={t('preferredLanguage')} icon="globe">
                <select id="profile-language" value={language}
                  onChange={event => setLanguage(event.target.value as UserProfile['preferred_language'])}>
                  <option value="fr">Français</option>
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </select>
              </ProfileField>
            </div>
          </div>
          <div className="profile-card-actions">
            {profileMutation.error && <p role="alert" className="error">{profileMutation.error.message}</p>}
            {profileMutation.isSuccess && <p role="status" className="profile-status">{t('profileSaved')}</p>}
            <button type="submit" className="profile-btn profile-btn-primary" disabled={profileMutation.isPending}>
              <Icon name="save" />
              <span>{t('save')}</span>
            </button>
          </div>
        </form>

        <div className="profile-divider" aria-hidden="true" />

        <form className="profile-column" aria-labelledby="profile-security-heading" onSubmit={submitPassword}>
          <div className="profile-card-head">
            <span className="profile-card-icon profile-card-icon-security" aria-hidden="true"><Icon name="lock" /></span>
            <div>
              <h2 id="profile-security-heading">{t('profileSecurity')}</h2>
              <p>{t('profileSecurityHelp')}</p>
            </div>
          </div>
          <div className="profile-fields">
            <label className="profile-field" htmlFor="current-password">
              <span className="profile-label">{t('portal:currentPassword')}</span>
              <span className="profile-control">
                <Icon name="lock" />
                <input id="current-password" type={showCurrent ? 'text' : 'password'} autoComplete="current-password"
                  maxLength={128} required value={current} onChange={event => setCurrent(event.target.value)} />
                <button type="button" className="profile-toggle" aria-pressed={showCurrent}
                  aria-label={t(showCurrent ? 'portal:hidePassword' : 'portal:showPassword')}
                  onClick={() => setShowCurrent(value => !value)}>
                  <Icon name={showCurrent ? 'eyeOff' : 'eye'} />
                </button>
              </span>
            </label>
            <label className="profile-field" htmlFor="new-password">
              <span className="profile-label">{t('portal:newPassword')}</span>
              <span className="profile-control">
                <Icon name="lock" />
                <input id="new-password" type={showNext ? 'text' : 'password'} autoComplete="new-password"
                  maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} />
                <button type="button" className="profile-toggle" aria-pressed={showNext}
                  aria-label={t(showNext ? 'portal:hidePassword' : 'portal:showPassword')}
                  onClick={() => setShowNext(value => !value)}>
                  <Icon name={showNext ? 'eyeOff' : 'eye'} />
                </button>
              </span>
            </label>
            <p className="profile-hint">{t('passwordHelp')}</p>
            <label className="profile-field" htmlFor="confirm-password">
              <span className="profile-label">{t('portal:confirmPassword')}</span>
              <span className="profile-control">
                <Icon name="lock" />
                <input id="confirm-password" type={showNext ? 'text' : 'password'} autoComplete="new-password"
                  maxLength={128} required value={confirmation} onChange={event => setConfirmation(event.target.value)} />
                <button type="button" className="profile-toggle" aria-pressed={showNext}
                  aria-label={t(showNext ? 'portal:hidePassword' : 'portal:showPassword')}
                  onClick={() => setShowNext(value => !value)}>
                  <Icon name={showNext ? 'eyeOff' : 'eye'} />
                </button>
              </span>
            </label>
          </div>
          <div className="profile-card-actions">
            {invalid && <p role="alert" className="error">{t('portal:passwordMismatch')}</p>}
            {passwordMutation.error && <p role="alert" className="error">{passwordMutation.error.message}</p>}
            {passwordMutation.isSuccess && <p role="status" className="profile-status">{t('portal:passwordChanged')}</p>}
            <button type="submit" className="profile-btn profile-btn-olive" disabled={passwordMutation.isPending}>
              <Icon name="lock" />
              <span>{t('portal:changePassword')}</span>
            </button>
          </div>
        </form>
      </div>
    </section>
  </main>
}
