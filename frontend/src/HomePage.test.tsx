import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'
import type { UserProfile } from './types'

function show() {
  const fetcher = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () =>
    url === '/api/auth/session/' ? { user: null, csrfToken: 'test-csrf' }
      : { count: 0, next: null, previous: null, results: [] } }))
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<QueryClientProvider client={client}><MemoryRouter><App /></MemoryRouter></QueryClientProvider>)
  return fetcher
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('fr')
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() { return false },
    }),
  })
})

it('utilise le logo et les assets fournis avec de vrais textes et des liens fonctionnels', async () => {
  show()
  expect(await screen.findByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/connexion')
  expect(screen.getAllByAltText('ZitouNet')[0]).toHaveAttribute('src', '/logo-zitounet.png')
  expect(screen.getByRole('link', { name: 'Créer un compte' })).toHaveAttribute('href', '/inscription')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/De l'olivier\s+à l'huilerie,\s+chaque minute compte\./)
  expect(document.querySelector('h1 em')).toHaveTextContent('compte.')
  expect(document.querySelector('.hero-generated')).toHaveAttribute('src', '/assets/generated/hero-horizon.jpg')
  expect(document.querySelector('.hero-panel-card')).toBeNull()
  expect(document.querySelectorAll('.step-card > img')).toHaveLength(3)
  expect(document.querySelector('img[src*="homepage-reference"]')).toBeNull()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Comment ça marche' }))
  expect(document.activeElement).toHaveAttribute('id', 'comment-ca-marche')
  expect(screen.getByRole('link', { name: 'Explorer les alternatives' })).toHaveAttribute('href', '/huileries')
})

it('n’affiche plus le bloc espace récolte sur l’accueil agriculteur', async () => {
  const user: UserProfile = { id: 24, username: 'amina', email: 'amina@example.test', first_name: 'Amina', last_name: 'Ben Ali',
    phone_number: '', role: 'agriculteur', preferred_language: 'fr', is_administrator: false }
  const fetcher = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => {
    if (url === '/api/auth/session/') return { user, csrfToken: 'test-csrf' }
    return { count: 0, next: null, previous: null, results: [] }
  } }))
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<QueryClientProvider client={client}><MemoryRouter><App /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByRole('heading', { level: 1 })).toBeVisible()
  expect(document.querySelector('.farmer-home')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Bonjour, Amina' })).not.toBeInTheDocument()
  expect(screen.queryByText('Votre espace récolte')).not.toBeInTheDocument()
  expect(screen.queryByRole('heading', { name: 'Activité de la période' })).not.toBeInTheDocument()
})

it('traduit le nouvel accueil et conserve le menu et la navigation en arabe RTL puis en anglais', async () => {
  const user = userEvent.setup(); show()
  const toggle = await screen.findByLabelText('Ouvrir le menu')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await user.click(screen.getByRole('button', { name: 'Langue' }))
  await user.click(screen.getByRole('option', { name: /العربية/ }))
  expect(document.documentElement.dir).toBe('rtl')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('كل دقيقة تُحدث فرقاً.')
  expect(screen.getByRole('heading', { name: 'معصرتك ممتلئة؟ لنجد بديلاً قريباً.' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'اللغة' }))
  await user.click(screen.getByRole('option', { name: /English/ }))
  expect(document.documentElement.dir).toBe('ltr')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('every minute matters.')
})

it('utilise le hero généré animé sans vidéo legacy', async () => {
  show()
  expect(await screen.findByRole('heading', { level: 1 })).toBeVisible()
  expect(document.querySelector('video')).toBeNull()
  expect(document.querySelector('.hero-generated')).toHaveAttribute('src', '/assets/generated/hero-horizon.jpg')
  expect(document.querySelector('.hero-orb')).toHaveAttribute('src', '/assets/generated/hero-orb.jpg')
  expect(document.querySelectorAll('.hero-orbit')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: /paysage/i })).not.toBeInTheDocument()
})
