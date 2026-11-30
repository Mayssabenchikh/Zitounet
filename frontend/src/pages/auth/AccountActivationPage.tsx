import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { activateAccount, requestAccountActivation } from '../../api'
import AuthLayout from '../../layouts/AuthLayout'

export default function AccountActivationPage() {
  const { t } = useTranslation(['auth', 'common'])
  const location = useLocation()
  const navigate = useNavigate()
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token'))
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(Boolean(token))
  const [activation, setActivation] = useState<'success' | 'error' | 'idle'>(token ? 'idle' : 'error')
  const [message, setMessage] = useState('')
  const [resent, setResent] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (token) navigate(location.pathname + location.search, { replace: true })
  }, [location.pathname, location.search, navigate, token])

  useEffect(() => {
    if (!token) return
    let current = true
    void activateAccount(token).then(result => {
      if (current) { setActivation('success'); setMessage(result.message) }
    }).catch(reason => {
      if (current) {
        setActivation('error')
        setError(reason instanceof Error ? reason.message : t('activationInvalid'))
      }
    }).finally(() => { if (current) setBusy(false) })
    return () => { current = false }
  }, [token, t])

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setResent(false)
    try {
      await requestAccountActivation(email)
      setMessage(t('activationRequestSent')); setResent(true)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('common:networkError'))
    } finally { setBusy(false) }
  }

  return <AuthLayout title={t('activationTitle')} intro={t('activationIntro')}>
    {busy && <p role="status">{t('common:loading')}</p>}
    {activation === 'success' && <div role="status"><p>{message || t('activationDone')}</p>
      <Link className="primary-button" to="/connexion">{t('login')}</Link></div>}
    {activation === 'error' && token && <p role="alert" className="error">{error || t('activationInvalid')}</p>}
    {(!token || activation === 'error') && <>
      {resent && <p role="status">{message}</p>}
      <form onSubmit={resend} aria-label={t('activationResend')}>
        <label htmlFor="activation-email">{t('email')}</label>
        <input id="activation-email" type="email" autoComplete="email" required maxLength={254} dir="ltr"
          value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
        {error && !token && <p role="alert" className="error">{error}</p>}
        <button className="primary-button" disabled={busy}>{t(busy ? 'common:loading' : 'activationResend')}</button>
      </form>
    </>}
    <p className="auth-alternate"><Link to="/connexion">{t('backToLogin')}</Link></p>
  </AuthLayout>
}
