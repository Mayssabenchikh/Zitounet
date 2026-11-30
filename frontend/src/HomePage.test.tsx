import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'
import type { UserProfile } from './types'

const mill = { id: 7, nom: '[DÉMO] Huilerie de test', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '',
  statut: 'active', longitude: 10.76, latitude: 34.74, distance_km: 4.2, capacite_totale_kg_h: 1400, nombre_lignes_actives: 1 }

function show(rows: typeof mill[] = []) {
  const fetcher = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () =>
    url === '/api/auth/session/' ? { user: null, csrfToken: 'test-csrf' }
      : { count: rows.length, next: null, previous: null, results: rows } }))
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
  expect(document.querySelector('.hero-panel-card')).toBeInTheDocument()
  expect(document.querySelectorAll('.step-card > img')).toHaveLength(3)
  expect(document.querySelector('img[src*="homepage-reference"]')).toBeNull()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Comment ça marche' }))
  expect(document.activeElement).toHaveAttribute('id', 'comment-ca-marche')
  expect(screen.getByRole('link', { name: 'Explorer les alternatives' })).toHaveAttribute('href', '/huileries')
})

it('conserve un état vide réel sans créer de marqueur ou de disponibilité de démonstration', async () => {
  show()
  expect(await screen.findByRole('heading', { name: 'Aucune huilerie pour cette recherche' })).toBeVisible()
  expect(document.querySelectorAll('.home-explorer .mill-card')).toHaveLength(0)
  expect(document.querySelectorAll('.leaflet-interactive')).toHaveLength(0)
  expect(screen.queryByText('Disponible aujourd’hui')).not.toBeInTheDocument()
})

it('intègre à l’accueil agriculteur uniquement ses réservations et opérations réelles', async () => {
  const user: UserProfile = { id: 24, username: 'amina', email: 'amina@example.test', first_name: 'Amina', last_name: 'Ben Ali',
    phone_number: '', role: 'agriculteur', preferred_language: 'fr', is_administrator: false }
  const stats = { reservations: 2, par_statut: { en_attente: 1, confirmee: 1 }, operations_terminees: 1,
    quantite_traitee_kg: '840', huileries_actives_accessibles: 0 }
  const booking = { id: 51, agriculteur_id: 24, huilerie_id: 7, huilerie_nom: 'Huilerie El Amal', ligne_id: 4, ligne_nom: 'Ligne 1',
    quantite_estimee_kg: '900', debut_prevu: '2027-01-15T08:00:00Z', fin_prevue: '2027-01-15T09:00:00Z', statut: 'confirmee', statut_libelle: 'Confirmée' }
  const operation = { id: 11, reservation_id: 42, quantite_reelle_kg: '840', debut_reel: '2027-01-10T08:00:00Z',
    fin_reelle: '2027-01-10T09:10:00Z', observation: '', origine_donnees: 'reelle' }
  const fetcher = vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => {
    if (url === '/api/auth/session/') return { user, csrfToken: 'test-csrf' }
    if (url === '/api/statistiques/') return stats
    if (url.startsWith('/api/indicateurs/')) return { ...stats, periode: { debut: '2027-01-01T00:00:00Z', fin: '2027-02-01T00:00:00Z', fuseau: 'Africa/Tunis' },
      inclure_fictives: false, durees: { operations_comparees: 0, prevues_moyenne_minutes: null, reelles_moyenne_minutes: null },
      occupation: { accessible: false, taux_pct: null }, pannes: { accessible: false } }
    if (url.startsWith('/api/reservations/?')) return { count: 1, next: null, previous: null, results: [booking] }
    if (url.startsWith('/api/operations/')) return { count: 1, next: null, previous: null, results: [operation] }
    return { count: 0, next: null, previous: null, results: [] }
  } }))
  vi.stubGlobal('fetch', fetcher)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<QueryClientProvider client={client}><MemoryRouter><App /></MemoryRouter></QueryClientProvider>)
  await waitFor(() => expect(document.querySelector('.farmer-home')).toBeInTheDocument())
  expect(await screen.findByRole('heading', { name: 'Bonjour, Amina' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Mes réservations' })).toBeVisible()
  expect(screen.getByText('Huilerie El Amal')).toBeVisible()
  expect(screen.getByText('Quantité réelle : 840 kg')).toBeVisible()
  expect(screen.getAllByRole('link', { name: 'Trouver une huilerie' }).some(link => link.getAttribute('href') === '/#explorer')).toBe(true)
  expect(screen.getByRole('heading', { name: 'Des huileries vérifiées, près de vous.' })).toBeVisible()
  expect(fetcher.mock.calls.some(([url]) => url.includes('inclure_fictives=true'))).toBe(false)
})

it('affiche les données du catalogue et identifie les images et les enregistrements fictifs', async () => {
  show([mill])
  expect(await screen.findByRole('heading', { name: mill.nom })).toBeVisible()
  expect(screen.getByText('Mode démonstration — données fictives')).toBeVisible()
  expect(screen.getByText('Visuel fictif d’illustration, pas une photo de cet établissement.')).toBeVisible()
  expect(screen.getByText(/1\s400 kg\/h/)).toBeVisible()
  expect(screen.getByText('À 4,2 km')).toBeVisible()
  expect(screen.getByText('Créneau à vérifier')).toBeVisible()
})

it('traduit le nouvel accueil et conserve le menu et la navigation en arabe RTL puis en anglais', async () => {
  const user = userEvent.setup(); show()
  const toggle = await screen.findByLabelText('Ouvrir le menu')
  fireEvent.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await user.selectOptions(screen.getByRole('combobox', { name: 'Langue' }), 'ar')
  expect(document.documentElement.dir).toBe('rtl')
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('كل دقيقة تُحدث فرقاً.')
  expect(screen.getByRole('heading', { name: 'معصرتك ممتلئة؟ لنجد بديلاً قريباً.' })).toBeVisible()
  await user.selectOptions(screen.getByRole('combobox'), 'en')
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
