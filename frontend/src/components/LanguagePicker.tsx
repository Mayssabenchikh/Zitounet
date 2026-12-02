import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

const LANGUAGES = [
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'ar', label: 'العربية', flag: '🇹🇳' },
  { code: 'en', label: 'English', flag: '🇬🇧' },
] as const

export function LanguagePicker() {
  const { t, i18n } = useTranslation('common')
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const currentCode = (i18n.resolvedLanguage ?? 'fr').slice(0, 2)
  const current = LANGUAGES.find(language => language.code === currentCode) ?? LANGUAGES[0]

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return <div className={`language-picker${open ? ' is-open' : ''}`} ref={rootRef}>
    <button type="button" className="language-picker-trigger" aria-label={t('language')}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
      onClick={() => setOpen(value => !value)}>
      <span className="language-flag" aria-hidden="true">{current.flag}</span>
      <span className="language-meta">
        <span className="language-code">{current.code.toUpperCase()}</span>
        <span className="language-name" lang={current.code}>{current.label}</span>
      </span>
      <span className="language-caret" aria-hidden="true" />
    </button>
    {open && <ul id={listId} className="language-picker-menu" role="listbox" aria-label={t('language')}>
      {LANGUAGES.map(language => {
        const selected = language.code === current.code
        return <li key={language.code} role="presentation">
          <button type="button" className={`language-option${selected ? ' is-selected' : ''}`}
            role="option" aria-selected={selected} lang={language.code}
            onClick={() => { void i18n.changeLanguage(language.code); setOpen(false) }}>
            <span className="language-flag" aria-hidden="true">{language.flag}</span>
            <span className="language-option-copy">
              <span className="language-option-code">{language.code.toUpperCase()}</span>
              <span className="language-option-label">{language.label}</span>
            </span>
            {selected && <span className="language-option-check" aria-hidden="true">✓</span>}
          </button>
        </li>
      })}
    </ul>}
  </div>
}
