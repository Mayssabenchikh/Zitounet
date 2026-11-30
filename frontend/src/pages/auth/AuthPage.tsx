import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { signIn, signUp } from '../../api'
import { useAuth } from '../../Auth'
import AuthLayout from '../../layouts/AuthLayout'
import { safeReturn } from '../../features/auth/access'

export default function AuthPage({ register = false }: { register?: boolean }) {
  const { t } = useTranslation(['auth', 'portal', 'common'])
  const { user, pending, acceptSession } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [registrationSent, setRegistrationSent] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [values, setValues] = useState({ username: '', email: '', first_name: '', last_name: '', phone_number: '',
    password: '', confirmation: '', role: 'agriculteur' })
  const update = (name: keyof typeof values, value: string) => setValues(previous => ({ ...previous, [name]: value }))
  if (pending) return <main className="auth-loading"><p role="status">{t('common:loading')}</p></main>
  if (user) return <Navigate to={safeReturn(params.get('next'), user)} replace />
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
      const session = await signIn(values.username, values.password)
      if (!session.user) throw new Error(t('sessionError'))
      await acceptSession(session)
      navigate(safeReturn(params.get('next'), session.user), { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:networkError'))
      setValues(previous => ({ ...previous, password: '', confirmation: '' }))
    } finally { setBusy(false) }
  }
  const alternate = `${register ? '/connexion' : '/inscription'}${params.get('next') ? `?${new URLSearchParams({ next: params.get('next')! })}` : ''}`
  if (registrationSent) return <AuthLayout register title={t('activationTitle')} intro={t('activationSent')}>
    <p role="status">{t('activationSentHelp')}</p>
    <p><Link to="/activation-compte">{t('activationResendLink')}</Link></p>
    <p className="auth-alternate"><Link to="/connexion">{t('login')}</Link></p>
  </AuthLayout>
  return <AuthLayout register={register} title={t(register ? 'register' : 'login')} intro={t(register ? 'portal:registerIntro' : 'portal:loginIntro')}>
        <form onSubmit={submit} aria-label={t(register ? 'register' : 'login')}>
          <fieldset disabled={busy}>
            {register && <div className="auth-field-grid">{(['first_name', 'last_name'] as const).map(name => <div key={name}>
              <label htmlFor={`auth-${name}`}>{t(name === 'first_name' ? 'firstName' : 'lastName')}</label>
              <input id={`auth-${name}`} maxLength={150} autoComplete={name === 'first_name' ? 'given-name' : 'family-name'} value={values[name]} onChange={event => update(name, event.target.value)} /></div>)}</div>}
            <label htmlFor="auth-username">{t('username')}</label><input id="auth-username" required maxLength={150} autoComplete="username" dir="ltr" value={values.username} onChange={event => update('username', event.target.value)} />
            {register && <><label htmlFor="auth-email">{t('email')}</label><input id="auth-email" type="email" required maxLength={254} autoComplete="email" dir="ltr" value={values.email} onChange={event => update('email', event.target.value)} />
              <label htmlFor="auth-phone">{t('phone')}</label><input id="auth-phone" type="tel" maxLength={20} autoComplete="tel" dir="ltr" value={values.phone_number} onChange={event => update('phone_number', event.target.value)} />
              <label htmlFor="auth-role">{t('role')}</label><select id="auth-role" value={values.role} onChange={event => update('role', event.target.value)}><option value="agriculteur">{t('farmer')}</option><option value="proprietaire">{t('owner')}</option></select></>}
            <label htmlFor="auth-password">{t('password')}</label><div className="password-control"><input id="auth-password" required type={showPassword ? 'text' : 'password'} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} dir="ltr" value={values.password} onChange={event => update('password', event.target.value)} />
              <button type="button" aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{t(showPassword ? 'portal:hidePassword' : 'portal:showPassword')}</button></div>
            {!register && <Link className="forgot-password-link" to="/mot-de-passe-oublie">{t('portal:forgotPassword')}</Link>}
            {register && <><p className="field-hint">{t('passwordHelp')}</p><label htmlFor="auth-confirmation">{t('portal:confirmPassword')}</label>
              <input id="auth-confirmation" required type={showPassword ? 'text' : 'password'} maxLength={128} autoComplete="new-password" dir="ltr" value={values.confirmation} onChange={event => update('confirmation', event.target.value)} /></>}
            <p role="alert" className={error ? 'error' : undefined}>{error}</p>
            <button className="primary-button">{t(busy ? 'common:loading' : register ? 'register' : 'login')}</button>
          </fieldset>
        </form><p className="auth-alternate">{t(register ? 'portal:haveAccount' : 'portal:newAccount')} <Link to={alternate}>{t(register ? 'login' : 'register')}</Link></p>
        <p className="field-hint">{t('portal:sessionNote')}</p>
  </AuthLayout>
}
