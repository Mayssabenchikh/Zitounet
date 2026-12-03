import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { isLoginOtpChallenge, resendLoginOtp, signIn, signUp, verifyLoginOtp } from '../../api'
import { useAuth } from '../../Auth'
import AuthLayout from '../../layouts/AuthLayout'
import { safeReturn } from '../../features/auth/access'
import { Icon, type IconName } from '../../Visuals'
import type { LoginOTPChallenge } from '../../types'

function AuthField({
  id, label, icon, children, hint,
}: {
  id: string; label: string; icon: IconName; children: ReactNode; hint?: string
}) {
  return (
    <div className="auth-field">
      <label className="auth-field-label" htmlFor={id}>{label}</label>
      <div className="auth-field-control">
        <Icon name={icon} />
        {children}
      </div>
      {hint ? <p className="auth-field-hint" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  )
}

export default function AuthPage({ register = false }: { register?: boolean }) {
  const { t } = useTranslation(['auth', 'portal', 'common'])
  const { user, pending, acceptSession } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [registrationSent, setRegistrationSent] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [otp, setOtp] = useState<LoginOTPChallenge | null>(null)
  const [otpCode, setOtpCode] = useState('')
  const [values, setValues] = useState({
    username: '', email: '', first_name: '', last_name: '', phone_number: '',
    password: '', confirmation: '', role: 'agriculteur',
  })
  const update = (name: keyof typeof values, value: string) => setValues(previous => ({ ...previous, [name]: value }))
  if (pending) return <main className="auth-loading"><p role="status">{t('common:loading')}</p></main>
  if (user) {
    return <Navigate to={user.must_change_password ? '/profil' : safeReturn(params.get('next'), user)} replace />
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('')
    if (register && values.password !== values.confirmation) { setError(t('portal:passwordMismatch')); return }
    setBusy(true)
    try {
      if (register) {
        await signUp(values.username, values.email, values.password, values.role, {
          first_name: values.first_name, last_name: values.last_name, phone_number: values.phone_number,
        })
        setRegistrationSent(true)
        return
      }
      if (otp) {
        const session = await verifyLoginOtp(otp.challenge, otpCode)
        if (!session.user) throw new Error(t('sessionError'))
        await acceptSession(session)
        navigate(session.user.must_change_password ? '/profil' : safeReturn(params.get('next'), session.user), { replace: true })
        return
      }
      const payload = await signIn(values.username, values.password)
      if (isLoginOtpChallenge(payload)) {
        setOtp(payload)
        setOtpCode('')
        setValues(previous => ({ ...previous, password: '' }))
        return
      }
      if (!payload.user) throw new Error(t('sessionError'))
      await acceptSession(payload)
      navigate(payload.user.must_change_password ? '/profil' : safeReturn(params.get('next'), payload.user), { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:networkError'))
      if (!otp) setValues(previous => ({ ...previous, password: '', confirmation: '' }))
      else setOtpCode('')
    } finally { setBusy(false) }
  }

  async function resendOtp() {
    if (!otp || busy) return
    setBusy(true); setError('')
    try {
      const next = await resendLoginOtp(otp.challenge)
      setOtp(next)
      setOtpCode('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:networkError'))
    } finally { setBusy(false) }
  }

  const alternate = `${register ? '/connexion' : '/inscription'}${params.get('next') ? `?${new URLSearchParams({ next: params.get('next')! })}` : ''}`
  const passwordToggleLabel = t(showPassword ? 'portal:hidePassword' : 'portal:showPassword')
  const confirmationToggleLabel = t(showConfirmation ? 'portal:hidePassword' : 'portal:showPassword')

  if (registrationSent) return (
    <AuthLayout register title={t('activationTitle')} intro={t('activationSent')}>
      <p role="status">{t('activationSentHelp')}</p>
      <p><Link to="/activation-compte">{t('activationResendLink')}</Link></p>
      <p className="auth-alternate">
        <Link to="/connexion" className="auth-alternate-link">
          <Icon name="lock" /><span>{t('login')}</span>
        </Link>
      </p>
    </AuthLayout>
  )

  if (otp) return (
    <AuthLayout title={t('otpTitle')} intro={t('otpIntro', { email: otp.emailHint })}>
      <form className="auth-form" onSubmit={submit} aria-label={t('otpTitle')}>
        <fieldset disabled={busy}>
          <AuthField id="auth-otp" label={t('otpCode')} icon="mail" hint={t('otpHelp')}>
            <input id="auth-otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
              autoComplete="one-time-code" dir="ltr" value={otpCode}
              onChange={event => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
          </AuthField>
          <p role="alert" className={error ? 'error' : undefined}>{error}</p>
          <button className="primary-button auth-submit-button" type="submit">
            {!busy && <Icon name="lock" />}
            <span>{t(busy ? 'common:loading' : 'otpVerify')}</span>
          </button>
          <button type="button" className="text-button" disabled={busy} onClick={() => void resendOtp()}>
            {t('otpResend')}
          </button>
        </fieldset>
      </form>
      <p className="auth-alternate">
        <button type="button" className="auth-back-login" disabled={busy}
          onClick={() => { setOtp(null); setOtpCode(''); setError('') }}>
          <Icon name="back" /><span>{t('otpBack')}</span>
        </button>
      </p>
    </AuthLayout>
  )

  return (
    <AuthLayout register={register} title={t(register ? 'register' : 'login')} intro={t(register ? 'portal:registerIntro' : 'portal:loginIntro')}>
      <form className={register ? 'auth-form auth-form-register' : 'auth-form'} onSubmit={submit} aria-label={t(register ? 'register' : 'login')}>
        <fieldset disabled={busy}>
          {register ? (
            <>
              <div className="auth-field-grid">
                <AuthField id="auth-first_name" label={t('firstName')} icon="user">
                  <input id="auth-first_name" maxLength={150} autoComplete="given-name" value={values.first_name}
                    onChange={event => update('first_name', event.target.value)} />
                </AuthField>
                <AuthField id="auth-last_name" label={t('lastName')} icon="user">
                  <input id="auth-last_name" maxLength={150} autoComplete="family-name" value={values.last_name}
                    onChange={event => update('last_name', event.target.value)} />
                </AuthField>
              </div>

              <div className="auth-field-grid">
                <AuthField id="auth-username" label={t('username')} icon="user">
                  <input id="auth-username" required maxLength={150} autoComplete="username" dir="ltr"
                    value={values.username} onChange={event => update('username', event.target.value)} />
                </AuthField>
                <AuthField id="auth-phone" label={t('phone')} icon="phone">
                  <input id="auth-phone" type="tel" maxLength={20} autoComplete="tel" dir="ltr"
                    value={values.phone_number} onChange={event => update('phone_number', event.target.value)} />
                </AuthField>
              </div>

              <AuthField id="auth-email" label={t('email')} icon="mail">
                <input id="auth-email" type="email" required maxLength={254} autoComplete="email" dir="ltr"
                  value={values.email} onChange={event => update('email', event.target.value)} />
              </AuthField>

              <div className="auth-role-block">
                <span className="auth-field-label" id="auth-role-label">{t('role')}</span>
                <div className="auth-role-options" role="radiogroup" aria-labelledby="auth-role-label">
                  <button type="button" className={`auth-role-card${values.role === 'agriculteur' ? ' is-active' : ''}`}
                    aria-pressed={values.role === 'agriculteur'} onClick={() => update('role', 'agriculteur')}>
                    <Icon name="leaf" />
                    <span>
                      <strong>{t('farmer')}</strong>
                      <small>{t('portal:farmerRoleHelp')}</small>
                    </span>
                  </button>
                  <button type="button" className={`auth-role-card${values.role === 'proprietaire' ? ' is-active' : ''}`}
                    aria-pressed={values.role === 'proprietaire'} onClick={() => update('role', 'proprietaire')}>
                    <Icon name="mill" />
                    <span>
                      <strong>{t('owner')}</strong>
                      <small>{t('portal:ownerRoleHelp')}</small>
                    </span>
                  </button>
                </div>
              </div>

              <div className="auth-field-grid auth-password-row">
                <AuthField id="auth-password" label={t('password')} icon="lock">
                  <input id="auth-password" required type={showPassword ? 'text' : 'password'} maxLength={128}
                    autoComplete="new-password" dir="ltr" aria-describedby="auth-password-hint"
                    value={values.password} onChange={event => update('password', event.target.value)} />
                  <button type="button" className="auth-toggle" aria-pressed={showPassword} aria-label={passwordToggleLabel}
                    onClick={() => setShowPassword(value => !value)}>
                    <Icon name={showPassword ? 'eyeOff' : 'eye'} />
                  </button>
                </AuthField>
                <AuthField id="auth-confirmation" label={t('portal:confirmPassword')} icon="lock">
                  <input id="auth-confirmation" required type={showConfirmation ? 'text' : 'password'} maxLength={128}
                    autoComplete="new-password" dir="ltr" value={values.confirmation}
                    onChange={event => update('confirmation', event.target.value)} />
                  <button type="button" className="auth-toggle" aria-pressed={showConfirmation} aria-label={confirmationToggleLabel}
                    onClick={() => setShowConfirmation(value => !value)}>
                    <Icon name={showConfirmation ? 'eyeOff' : 'eye'} />
                  </button>
                </AuthField>
              </div>
              <p className="auth-field-hint" id="auth-password-hint">{t('passwordHelp')}</p>
            </>
          ) : (
            <>
              <AuthField id="auth-username" label={t('username')} icon="user">
                <input id="auth-username" required maxLength={150} autoComplete="username" dir="ltr"
                  value={values.username} onChange={event => update('username', event.target.value)} />
              </AuthField>
              <AuthField id="auth-password" label={t('password')} icon="lock">
                <input id="auth-password" required type={showPassword ? 'text' : 'password'} maxLength={128}
                  autoComplete="current-password" dir="ltr"
                  value={values.password} onChange={event => update('password', event.target.value)} />
                <button type="button" className="auth-toggle" aria-pressed={showPassword} aria-label={passwordToggleLabel}
                  onClick={() => setShowPassword(value => !value)}>
                  <Icon name={showPassword ? 'eyeOff' : 'eye'} />
                </button>
              </AuthField>
              <Link className="forgot-password-link" to="/mot-de-passe-oublie">{t('portal:forgotPassword')}</Link>
            </>
          )}

          <p role="alert" className={error ? 'error' : undefined}>{error}</p>

          <button className="primary-button auth-submit-button" type="submit">
            {!busy && <Icon name={register ? 'userPlus' : 'lock'} />}
            <span>{t(busy ? 'common:loading' : register ? 'register' : 'login')}</span>
          </button>
        </fieldset>
      </form>

      <p className="auth-alternate">
        {t(register ? 'portal:haveAccount' : 'portal:newAccount')}{' '}
        <Link to={alternate} className="auth-alternate-link">
          <Icon name={register ? 'lock' : 'userPlus'} />
          <span>{t(register ? 'login' : 'register')}</span>
        </Link>
      </p>
      <p className="field-hint">{t('portal:sessionNote')}</p>
    </AuthLayout>
  )
}
