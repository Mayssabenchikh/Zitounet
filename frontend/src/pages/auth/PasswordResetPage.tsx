import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { confirmPasswordReset, getSession, requestPasswordReset } from '../../api'
import { useAuth } from '../../Auth'
import AuthLayout from '../../layouts/AuthLayout'
import { Icon } from '../../Visuals'

export default function PasswordResetPage({ confirm = false }: { confirm?: boolean }) {
  const { t, i18n } = useTranslation(['portal', 'auth', 'common'])
  const { acceptSession, refresh } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [credentials] = useState(() => {
    const values = new URLSearchParams(location.hash.slice(1))
    return { uid: values.get('uid') ?? '', token: values.get('token') ?? '', language: values.get('lang') }
  })
  useEffect(() => {
    if (!confirm || !location.hash) return
    if (credentials.language && ['fr', 'ar', 'en'].includes(credentials.language)) void i18n.changeLanguage(credentials.language)
    // Conserver le jeton uniquement en mémoire, hors de l'historique et des paramètres d'URL.
    navigate(location.pathname, { replace: true })
  }, [confirm, location.hash, location.pathname, credentials.language, i18n, navigate])
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [consoleDelivery, setConsoleDelivery] = useState(false)
  const invalidLink = confirm && (!credentials.uid || !credentials.token)
  async function submit(event: FormEvent) {
    event.preventDefault(); setError(''); setDone(false)
    if (confirm && password !== confirmation) { setError(t('passwordMismatch')); return }
    setBusy(true)
    try {
      if (confirm) {
        await confirmPasswordReset(credentials.uid, credentials.token, password, confirmation)
        setPassword(''); setConfirmation(''); setDone(true)
        try { await acceptSession(await getSession()) } catch { refresh() }
      } else {
        const result = await requestPasswordReset(email)
        setConsoleDelivery(result.delivery === 'console'); setDone(true)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:networkError'))
      setPassword(''); setConfirmation('')
    } finally { setBusy(false) }
  }
  return <AuthLayout title={t(confirm ? 'resetTitle' : 'forgotPassword')} intro={t(confirm ? 'resetIntro' : 'forgotIntro')}>
    {invalidLink && <p className="error" role="alert">{t('resetInvalid')}</p>}
    {done && <div className="reset-success" role="status"><p>{t(confirm ? 'resetDone' : 'resetSent')}</p>
      {!confirm && consoleDelivery && <p className="field-hint">{t('resetConsole')}</p>}</div>}
    {!invalidLink && !(confirm && done) && <form onSubmit={submit} aria-label={t(confirm ? 'resetTitle' : 'forgotPassword')}>
      <fieldset disabled={busy}>
        {!confirm ? <><label htmlFor="reset-email">{t('auth:email')}</label><input id="reset-email" type="email" required maxLength={254} autoComplete="email" dir="ltr" value={email} onChange={event => setEmail(event.target.value)} /></> : <>
          <label htmlFor="reset-password">{t('newPassword')}</label>
          <div className="password-control">
            <input id="reset-password" type={showPassword ? 'text' : 'password'} required maxLength={128} autoComplete="new-password" dir="ltr" value={password} onChange={event => setPassword(event.target.value)} />
            <button type="button" aria-pressed={showPassword}
              aria-label={t(showPassword ? 'hidePassword' : 'showPassword')}
              onClick={() => setShowPassword(value => !value)}>
              <Icon name={showPassword ? 'eyeOff' : 'eye'} />
            </button>
          </div>
          <p className="field-hint">{t('auth:passwordHelp')}</p>
          <label htmlFor="reset-confirmation">{t('confirmPassword')}</label>
          <div className="password-control">
            <input id="reset-confirmation" type={showConfirmation ? 'text' : 'password'} required maxLength={128} autoComplete="new-password" dir="ltr" value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            <button type="button" aria-pressed={showConfirmation}
              aria-label={t(showConfirmation ? 'hidePassword' : 'showPassword')}
              onClick={() => setShowConfirmation(value => !value)}>
              <Icon name={showConfirmation ? 'eyeOff' : 'eye'} />
            </button>
          </div>
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="primary-button auth-submit-button">{t(busy ? 'common:loading' : confirm ? 'resetSubmit' : 'resetSend')}</button>
      </fieldset>
    </form>}
    {confirm && !done && <p className="auth-alternate"><Link to="/mot-de-passe-oublie">{t('resetNewLink')}</Link></p>}
    <p className="auth-alternate"><Link to="/connexion">{t('backToLogin')}</Link></p>
  </AuthLayout>
}
