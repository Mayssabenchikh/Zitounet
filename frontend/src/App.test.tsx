import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n, { languageKey } from './i18n'

const mill = {
  id: 1, nom: '[TEST] Huilerie Sfax', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '',
  statut: 'active', longitude: 10.76, latitude: 34.74, distance_km: null,
  capacite_totale_kg_h: 1000, nombre_lignes_actives: 1,
}
const page = { count: 1, next: null, previous: null, results: [mill] }

function detailPayload(url: string, mills: typeof mill[] = [mill]) {
  const match = url.match(/^\/api\/huileries\/(\d+)\/$/)
  if (!match) return null
  return mills.find(item => item.id === Number(match[1])) ?? mills[0] ?? mill
}

function mockFetch(data: unknown = page) {
  const mills = data && typeof data === 'object' && data !== null && 'results' in data
    ? (data as typeof page).results as typeof mill[]
    : [mill]
  const fetcher = vi.fn().mockImplementation(async (url: string) => {
    const detail = detailPayload(url, mills)
    return { ok: true, json: async () => detail ?? data }
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

async function openMillFiche(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('link', { name: 'Voir la fiche' }))
  expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  return render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/huileries']}>
    <App />
  </MemoryRouter></QueryClientProvider>)
}

beforeEach(async () => {
  localStorage.clear()
  await i18n.changeLanguage('fr')
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined })
})

describe('Recherche connectée et multilingue', () => {
  it('affiche les étapes de transformation de l’huile sur la landing page', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/']}><App /></MemoryRouter></QueryClientProvider>)
    expect(screen.getByRole('heading', { name: /De l'olivier\s+à l'huilerie,\s+chaque minute\s+compte\./ })).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'Trouver une huilerie' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Comment ça marche' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Réception' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Extraction' })).toBeVisible()
  })

  it('sélectionne une huilerie sur la carte sans remplacer le point de recherche et traduit la fermeture du popup', async () => {
    const user = userEvent.setup(); mockFetch(); show()
    await screen.findByRole('region', { name: 'Carte interactive des huileries tunisiennes' })
    await screen.findByRole('heading', { name: mill.nom })
    const marker = document.querySelector('path.leaflet-interactive')!
    expect(marker).not.toBeNull()
    fireEvent.click(marker)
    expect(screen.queryByText('Un créneau pour votre récolte')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Latitude')).toHaveValue(null)
    expect(screen.getByLabelText('Longitude')).toHaveValue(null)
    const popupClose = document.querySelector('.leaflet-popup .popup-close')
    expect(popupClose).not.toBeNull()
    expect(screen.getAllByRole('link', { name: 'Voir la fiche' }).length).toBeGreaterThan(0)
    await user.click(popupClose!)
    await waitFor(() => expect(document.querySelector('.leaflet-popup')).toBeNull())
  })

  it('affiche les données API et distingue le statut actif du créneau à vérifier', async () => {
    mockFetch(); show()
    expect(await screen.findByRole('heading', { name: mill.nom })).toBeVisible()
    expect(screen.getByText('Créneau à vérifier')).toBeVisible()
    expect(screen.getByText('Huilerie active')).toBeVisible()
    expect(screen.getByText(/1\s000 kg\/h/)).toBeVisible()
    expect(await screen.findByRole('region', { name: 'Carte interactive des huileries tunisiennes' })).toBeInTheDocument()
  })

  it('change de langue sans rechargement, persiste le choix et adapte les contrôles Leaflet en RTL', async () => {
    const user = userEvent.setup(); mockFetch(); show()
    await screen.findByRole('heading', { name: mill.nom })
    await user.click(screen.getByRole('button', { name: 'Langue' }))
    await user.click(screen.getByRole('option', { name: /العربية/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(document.documentElement).toHaveAttribute('lang', 'ar')
    expect(localStorage.getItem(languageKey)).toBe('ar')
    expect(screen.getByRole('heading', { name: 'معاصر للاكتشاف' })).toBeVisible()
    expect(screen.getByTitle('تكبير').closest('.leaflet-right')).not.toBeNull()
    expect(document.querySelector('.leaflet-control-attribution')).toHaveTextContent('المساهمون')
    expect(screen.getByLabelText('خط العرض')).toHaveAttribute('dir', 'ltr')
    await user.click(screen.getByRole('button', { name: 'اللغة' }))
    await user.click(screen.getByRole('option', { name: /English/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('heading', { name: 'Olive mills to explore' })).toBeVisible()
    expect(screen.getByTitle('Zoom in').closest('.leaflet-left')).not.toBeNull()
  })

  it('demande la géolocalisation uniquement après action et ne persiste pas les coordonnées', async () => {
    const user = userEvent.setup()
    const locate = vi.fn(success => success({ coords: { longitude: 10.76, latitude: 34.74 } }))
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: locate } })
    const fetcher = mockFetch(); show()
    await screen.findByRole('heading', { name: mill.nom })
    expect(locate).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Utiliser ma position' }))
    expect(locate).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Latitude')).toHaveValue(34.74)
    expect(screen.getByLabelText('Longitude')).toHaveValue(10.76)
    expect(Object.keys(localStorage)).toEqual([languageKey])
    await user.click(screen.getByRole('button', { name: 'Rechercher les huileries' }))
    await waitFor(() => expect(fetcher.mock.calls.at(-1)![0]).toBe('/api/huileries/proches/?page=1'))
    const body = JSON.parse(fetcher.mock.calls.at(-1)![1].body)
    expect(body).toEqual({ longitude: 10.76, latitude: 34.74, rayon_km: 50 })
    expect(fetcher.mock.calls.at(-1)![1].headers['Accept-Language']).toBe('fr')
  })

  it('permet une recherche manuelle après refus de géolocalisation', async () => {
    const user = userEvent.setup()
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true, value: { getCurrentPosition: (_success: unknown, failure: (error: { code: number }) => void) => failure({ code: 1 }) },
    })
    const fetcher = mockFetch(); show()
    await screen.findByRole('button', { name: 'Utiliser ma position' })
    await user.click(screen.getByRole('button', { name: 'Utiliser ma position' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La localisation n’est pas autorisée')
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '34.74' } })
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '10.76' } })
    await user.click(screen.getByRole('button', { name: 'Rechercher les huileries' }))
    await waitFor(() => expect(fetcher.mock.calls.at(-1)![1].method).toBe('POST'))
  })

  it('affiche un état vide sans inventer des huileries', async () => {
    mockFetch({ ...page, count: 0, results: [] }); show()
    expect(await screen.findByRole('heading', { name: 'Aucune huilerie pour cette recherche' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: mill.nom })).not.toBeInTheDocument()
  })

  it('traduit les erreurs réseau et propose de réessayer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))); show()
    await waitFor(() => expect(screen.getAllByRole('alert').some(alert => alert.textContent?.includes('La connexion au serveur a échoué'))).toBe(true))
    expect(screen.getAllByRole('button', { name: 'Réessayer' })[0]).toBeVisible()
  })

  it('vérifie un véritable créneau via API sans le présenter comme une réservation', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('/disponibilite/') ? {
        huilerie_id: 1, disponible: true,
        lignes: [{ ligne_id: 1, nom: 'Ligne test', disponible: true, code: 'available', message: '',
          debut_prevu: '2027-01-15T08:00:00Z', fin_prevue: '2027-01-15T09:45:00Z', duree_minutes: 105 }],
      } : detailPayload(url) ?? page,
    }))
    vi.stubGlobal('fetch', fetcher); show()
    await openMillFiche(user)
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText('Créneau disponible')).toBeVisible()
    expect(screen.getByText('105 min, préparation comprise')).toBeVisible()
    expect(screen.getByText(/aucune réservation créée/i)).toBeVisible()
    const body = JSON.parse(fetcher.mock.calls.at(-1)![1].body)
    expect(body).toEqual({ quantite_kg: '1500', debut_prevu: '2027-01-15T08:00:00.000Z' })
  })

  it('signale une huilerie saturée sans proposer d’autres huileries', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('/disponibilite/') ? { huilerie_id: 1, disponible: false, lignes: [] }
        : detailPayload(url) ?? page,
    }))
    vi.stubGlobal('fetch', fetcher); show()
    await openMillFiche(user)
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText('Huilerie saturée pour ce créneau')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Autres huileries' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Autres huileries' })).not.toBeInTheDocument()
    expect(fetcher.mock.calls.every(call => !String(call[0]).includes('/recommandations/'))).toBe(true)
  })
})
