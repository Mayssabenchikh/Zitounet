import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { LanguagePicker } from '../components/LanguagePicker'
import { Icon } from '../Visuals'

export default function AuthLayout({ title, intro, register = false, children }: {
  title: string; intro: string; register?: boolean; children: ReactNode
}) {
  const { t } = useTranslation(['portal', 'common'])
  return <main className={`auth-page ${register ? 'register-page' : ''}`}>
    <aside className="auth-story"><Link to="/" aria-label={t('common:brand')}><img className="auth-logo" src="/logo-zitounet.png" alt={t('common:brand')} width="200" height="67" /></Link>
      <div><p className="premium-eyebrow">{t('authEyebrow')}</p><h2>{t(register ? 'registerStory' : 'loginStory')}</h2>
        <p>{t('authStoryBody')}</p><span className="auth-story-note">{t('authTrust')}</span></div>
      <p>{t('forHarvest')}</p></aside>
    <section className="auth-form-side">
      <div className="auth-topline">
        <Link to="/" className="auth-back-home">
          <Icon name="back" />
          <span>{t('backHome')}</span>
        </Link>
        <LanguagePicker />
      </div>
      <div className="auth-form-wrap">
        <p className="premium-eyebrow">{t('yourSpace')}</p>
        <h1>
          <span className="auth-title-icon" aria-hidden="true">
            <Icon name={register ? 'userPlus' : 'lock'} />
          </span>
          {title}
        </h1>
        <p className="auth-intro">{intro}</p>
        {children}
      </div>
    </section>
  </main>
}
