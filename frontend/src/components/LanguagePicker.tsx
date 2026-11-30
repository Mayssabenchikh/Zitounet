import { useTranslation } from 'react-i18next'

export function LanguagePicker() {
  const { t, i18n } = useTranslation('common')
  return <label className="language-picker"><span className="sr-only">{t('language')}</span>
    <select aria-label={t('language')} value={i18n.resolvedLanguage ?? 'fr'} onChange={event => void i18n.changeLanguage(event.target.value)}>
      <option value="ar" lang="ar">العربية</option><option value="fr" lang="fr">Français</option><option value="en" lang="en">English</option>
    </select></label>
}
