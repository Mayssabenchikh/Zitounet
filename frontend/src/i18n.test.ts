import { describe, expect, it, vi } from 'vitest'
import i18n, { detectLanguage, languageKey } from './i18n'
import { date, isoToTunisInput, number, tunisInputToISO } from './format'

describe('Catalogues et conventions tunisiennes', () => {
  it('dispose des mêmes clés et variables dans les trois langues et domaines', () => {
    const files = import.meta.glob<Record<string, unknown>>('./locales/**/*.json', { eager: true, import: 'default' })
    function flatten(value: Record<string, unknown>, prefix = ''): Record<string, string> {
      return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => typeof item === 'string'
        ? [[prefix + key, item]] : Object.entries(flatten(item as Record<string, unknown>, prefix + key + '.'))))
    }
    for (const domain of ['common', 'mills', 'bookings', 'recommendations', 'auth', 'workspace', 'predictions', 'insights', 'landing', 'portal']) {
      const french = flatten(files[`./locales/fr/${domain}.json`])
      for (const lang of ['en', 'ar']) {
        const translated = flatten(files[`./locales/${lang}/${domain}.json`])
        expect(Object.keys(translated).sort()).toEqual(Object.keys(french).sort())
        for (const key of Object.keys(french)) {
          expect(translated[key].trim()).not.toBe('')
          expect(translated[key].match(/{{\w+}}/g)?.sort() ?? []).toEqual(french[key].match(/{{\w+}}/g)?.sort() ?? [])
        }
      }
    }
  })

  it('retrouve une langue enregistrée et utilise le français en repli', async () => {
    localStorage.setItem(languageKey, 'ar')
    expect(detectLanguage()).toBe('ar')
    localStorage.removeItem(languageKey)
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('es-ES')
    expect(detectLanguage()).toBe('fr')
    await i18n.changeLanguage('de')
    expect(i18n.t('loading')).toBe('Chargement…')
  })

  it('interprète la saisie en heure tunisienne quel que soit le fuseau du navigateur', () => {
    expect(tunisInputToISO('2027-01-15T09:00')).toBe('2027-01-15T08:00:00.000Z')
    expect(tunisInputToISO('2027-07-15T09:00')).toBe('2027-07-15T08:00:00.000Z')
    expect(() => tunisInputToISO('2027-02-31T09:00')).toThrow('invalid_date')
    expect(() => tunisInputToISO('not-a-date')).toThrow('invalid_date')
    for (const value of ['2027-01-15T08:00:00.000Z', '2027-01-15T08:00:30.123Z']) {
      expect(tunisInputToISO(isoToTunisInput(value))).toBe(value)
    }
  })

  it('affiche dates et nombres dans les trois langues sans changer l’instant', () => {
    for (const lang of ['fr', 'en', 'ar']) {
      const formatted = date('2027-01-15T08:00:00Z', lang)
      expect(formatted).toMatch(/09:00|٠٩:٠٠/)
      expect(number(1500.5, lang)).not.toBe('1500.5')
    }
  })
})
