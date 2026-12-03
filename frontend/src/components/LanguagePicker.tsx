import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

function FlagFr() {
  return <svg viewBox="0 0 3 2" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="1" height="2" fill="#002395" />
    <rect x="1" width="1" height="2" fill="#fff" />
    <rect x="2" width="1" height="2" fill="#ED2939" />
  </svg>
}

function FlagTn() {
  return <svg viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="60" height="40" fill="#E70013" />
    <circle cx="30" cy="20" r="10" fill="#fff" />
    <circle cx="32" cy="20" r="8" fill="#E70013" />
    <polygon
      fill="#fff"
      points="37.2,20 33.4,21.2 34.6,24.9 31.6,22.6 28.6,24.9 29.8,21.2 26,20 29.8,18.8 28.6,15.1 31.6,17.4 34.6,15.1 33.4,18.8"
    />
  </svg>
}

function FlagGb() {
  return <svg viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="60" height="40" fill="#012169" />
    <path d="M0,0 60,40 M60,0 0,40" stroke="#fff" strokeWidth="8" />
    <path d="M0,0 60,40 M60,0 0,40" stroke="#C8102E" strokeWidth="5" />
    <path d="M30,0 V40 M0,20 H60" stroke="#fff" strokeWidth="13" />
    <path d="M30,0 V40 M0,20 H60" stroke="#C8102E" strokeWidth="7" />
  </svg>
}

const LANGUAGES: ReadonlyArray<{ code: string; label: string; flag: ReactNode }> = [
  { code: 'fr', label: 'Français', flag: <FlagFr /> },
  { code: 'ar', label: 'العربية', flag: <FlagTn /> },
  { code: 'en', label: 'English', flag: <FlagGb /> },
]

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
      <span className="language-flag">{current.flag}</span>
      <span className="language-name" lang={current.code}>{current.label}</span>
      <span className="language-caret" aria-hidden="true" />
    </button>
    {open && <ul id={listId} className="language-picker-menu" role="listbox" aria-label={t('language')}>
      {LANGUAGES.map(language => {
        const selected = language.code === current.code
        return <li key={language.code} role="presentation">
          <button type="button" className={`language-option${selected ? ' is-selected' : ''}`}
            role="option" aria-selected={selected} lang={language.code}
            onClick={() => { void i18n.changeLanguage(language.code); setOpen(false) }}>
            <span className="language-flag">{language.flag}</span>
            <span className="language-option-label">{language.label}</span>
            {selected && <span className="language-option-check" aria-hidden="true">✓</span>}
          </button>
        </li>
      })}
    </ul>}
  </div>
}
