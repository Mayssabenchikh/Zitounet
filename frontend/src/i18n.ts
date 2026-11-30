import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import frCommon from './locales/fr/common.json'
import frMills from './locales/fr/mills.json'
import frBookings from './locales/fr/bookings.json'
import enCommon from './locales/en/common.json'
import enMills from './locales/en/mills.json'
import enBookings from './locales/en/bookings.json'
import arCommon from './locales/ar/common.json'
import arMills from './locales/ar/mills.json'
import arBookings from './locales/ar/bookings.json'
import frRecommendations from './locales/fr/recommendations.json'
import enRecommendations from './locales/en/recommendations.json'
import arRecommendations from './locales/ar/recommendations.json'
import frAuth from './locales/fr/auth.json'
import arAuth from './locales/ar/auth.json'
import enAuth from './locales/en/auth.json'
import frWorkspace from './locales/fr/workspace.json'
import arWorkspace from './locales/ar/workspace.json'
import enWorkspace from './locales/en/workspace.json'
import frPredictions from './locales/fr/predictions.json'
import enPredictions from './locales/en/predictions.json'
import arPredictions from './locales/ar/predictions.json'
import frInsights from './locales/fr/insights.json'
import enInsights from './locales/en/insights.json'
import arInsights from './locales/ar/insights.json'
import frLanding from './locales/fr/landing.json'
import enLanding from './locales/en/landing.json'
import arLanding from './locales/ar/landing.json'

import frPortal from './locales/fr/portal.json'
import enPortal from './locales/en/portal.json'
import arPortal from './locales/ar/portal.json'
import frFarmer from './locales/fr/farmer.json'
import enFarmer from './locales/en/farmer.json'
import arFarmer from './locales/ar/farmer.json'

export const languageKey = 'zitounet.language'
export const languages = ['fr', 'ar', 'en'] as const

export function detectLanguage() {
  let stored: string | null = null
  try { stored = localStorage.getItem(languageKey) } catch { /* stockage désactivé */ }
  const candidate = stored ?? navigator.language.split('-')[0]
  return languages.includes(candidate as typeof languages[number]) ? candidate : 'fr'
}

export function applyLanguage(language: string) {
  const normalized = languages.includes(language as typeof languages[number]) ? language : 'fr'
  document.documentElement.lang = normalized
  document.documentElement.dir = normalized === 'ar' ? 'rtl' : 'ltr'
  try { localStorage.setItem(languageKey, normalized) } catch { /* préférence en mémoire */ }
}

void i18n.use(initReactI18next).init({
  resources: {
    fr: { common: frCommon, mills: frMills, bookings: frBookings, recommendations: frRecommendations, auth: frAuth, workspace: frWorkspace, predictions: frPredictions, insights: frInsights, landing: frLanding, portal: frPortal, farmer: frFarmer },
    en: { common: enCommon, mills: enMills, bookings: enBookings, recommendations: enRecommendations, auth: enAuth, workspace: enWorkspace, predictions: enPredictions, insights: enInsights, landing: enLanding, portal: enPortal, farmer: enFarmer },
    ar: { common: arCommon, mills: arMills, bookings: arBookings, recommendations: arRecommendations, auth: arAuth, workspace: arWorkspace, predictions: arPredictions, insights: arInsights, landing: arLanding, portal: arPortal, farmer: arFarmer },
  },
  lng: detectLanguage(), fallbackLng: 'fr', supportedLngs: [...languages],
  defaultNS: 'common', interpolation: { escapeValue: false },
})
i18n.on('languageChanged', applyLanguage)
applyLanguage(i18n.resolvedLanguage ?? 'fr')

export default i18n
