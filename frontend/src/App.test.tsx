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

function mockFetch(data: unknown = page) {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => data })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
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
    expect(await screen.findByText('Un créneau pour votre récolte')).toBeVisible()
    expect(screen.getByLabelText('Latitude')).toHaveValue(null)
    expect(screen.getByLabelText('Longitude')).toHaveValue(null)
    const closeButtons = screen.getAllByRole('button', { name: 'Fermer' })
    expect(closeButtons.length).toBe(2)
    await user.click(closeButtons.at(-1)!)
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
    await user.selectOptions(screen.getByRole('combobox'), 'ar')
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(document.documentElement).toHaveAttribute('lang', 'ar')
    expect(localStorage.getItem(languageKey)).toBe('ar')
    expect(screen.getByRole('heading', { name: 'محصولك يستحق المعصرة المناسبة.' })).toBeVisible()
    expect(screen.getByTitle('تكبير').closest('.leaflet-right')).not.toBeNull()
    expect(document.querySelector('.leaflet-control-attribution')).toHaveTextContent('المساهمون')
    expect(screen.getByLabelText('خط العرض')).toHaveAttribute('dir', 'ltr')
    await user.selectOptions(screen.getByRole('combobox'), 'en')
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('heading', { name: 'Your harvest. The right olive mill.' })).toBeVisible()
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
      } : page,
    }))
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText('Créneau disponible')).toBeVisible()
    expect(screen.getByText('105 min, préparation comprise')).toBeVisible()
    expect(screen.getByText(/Cette vérification ne crée pas de réservation/)).toBeVisible()
    const body = JSON.parse(fetcher.mock.calls.at(-1)![1].body)
    expect(body).toEqual({ quantite_kg: '1500', debut_prevu: '2027-01-15T08:00:00.000Z' })
  })

  it('propose automatiquement une alternative puis conserve sa quantité, son horaire et sa position', async () => {
    const user = userEvent.setup()
    const alternative = { ...mill, id: 2, nom: '[TEST] Alternative', longitude: 10.77, distance_km: .916 }
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () => {
      if (url.includes('/recommandations/')) return {
        classement: 'distance_attente_duree_capacite', verifie_le: '2027-01-01T08:00:00Z', suggestions: [],
        recommandations: [{ rang: 1, huilerie: alternative, ligne_id: 2, nom_ligne: 'Ligne alternative',
          debut_prevu: '2027-01-15T10:00:13.123Z', fin_prevue: '2027-01-15T11:00:13.123Z',
          duree_minutes: 60, attente_minutes: 121, capacite_kg_h: 2000, tampon_minutes: 15,
          motif_code: 'next_slot', motif: 'Premier créneau compatible.' }],
      }
      if (url.includes('/disponibilite/')) return { huilerie_id: 1, disponible: false, lignes: [] }
      return page
    } }))
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    fireEvent.change(screen.getByLabelText('Quantité estimée (kg)'), { target: { value: '1800' } })
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText('Sans position de recherche, les distances sont mesurées depuis cette huilerie.')).toBeVisible()
    expect(await screen.findByRole('heading', { name: alternative.nom })).toBeVisible()
    expect(screen.getByText(/à vol d’oiseau/)).toBeVisible()
    const recommendationCall = fetcher.mock.calls.find(call => call[0].includes('/recommandations/'))!
    expect(JSON.parse(recommendationCall[1].body)).toMatchObject({
      longitude: 10.76, latitude: 34.74, quantite_kg: '1800', huilerie_initiale_id: 1, attente_max_minutes: 180,
    })
    await user.click(screen.getByRole('button', { name: 'Voir sur la carte et consulter ce créneau' }))
    expect(screen.getByLabelText('Quantité estimée (kg)')).toHaveValue(1800)
    expect(screen.getByLabelText('Début souhaité — heure de Tunisie')).toHaveValue('2027-01-15T11:00:13.123')
    await waitFor(() => expect(document.querySelectorAll('path.leaflet-interactive').length).toBe(2))
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await waitFor(() => expect(fetcher.mock.calls.some(call => call[0] === '/api/huileries/2/disponibilite/')).toBe(true))
    const next = fetcher.mock.calls.find(call => call[0] === '/api/huileries/2/disponibilite/')!
    expect(JSON.parse(next[1].body)).toEqual({ quantite_kg: '1800', debut_prevu: '2027-01-15T10:00:13.123Z' })
    expect(fetcher.mock.calls.every(call => !call[0].includes('/reservations/'))).toBe(true)
  })

  it('élargit seulement la recherche demandée lorsque les alternatives sont vides', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('/recommandations/') ? { recommandations: [], suggestions: [
        { code: 'increase_radius', rayon_km: 100 }, { code: 'increase_wait', attente_max_minutes: 360 },
        { code: 'change_date' },
      ] } : url.includes('/disponibilite/') ? { disponible: false, lignes: [] } : page,
    }))
    vi.stubGlobal('fetch', fetcher); show()
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '34.7' } })
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '10.7' } })
    await user.click(screen.getByRole('button', { name: 'Rechercher les huileries' }))
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText('Distances mesurées depuis le point de recherche validé.')).toBeVisible()
    expect(await screen.findByText('Aucune autre huilerie ne propose de créneau compatible avec ces critères.')).toBeVisible()
    expect(fetcher.mock.calls.filter(call => call[0].includes('/recommandations/'))).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Rechercher dans un rayon de 100 km' }))
    await waitFor(() => expect(fetcher.mock.calls.filter(call => call[0].includes('/recommandations/'))).toHaveLength(2))
    const body = JSON.parse(fetcher.mock.calls.at(-1)![1].body)
    expect(body).toMatchObject({ longitude: 10.7, latitude: 34.7, rayon_km: 100, attente_max_minutes: 180 })
    expect(screen.queryByRole('button', { name: 'Voir sur la carte et consulter ce créneau' })).not.toBeInTheDocument()
  })

  it('explique l’absence de position sans inventer une origine pour les alternatives', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('/disponibilite/') ? { disponible: false, lignes: [] }
        : { ...page, results: [{ ...mill, longitude: null, latitude: null }] },
    }))
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    expect(await screen.findByText(/Choisissez un point sur la carte ou renseignez les coordonnées/)).toBeVisible()
    expect(fetcher.mock.calls.some(call => call[0].includes('/recommandations/'))).toBe(false)
  })

  it('traduit les alternatives en arabe RTL puis en anglais et synchronise la langue API', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn().mockImplementation(async (url: string) => ({ ok: true, json: async () =>
      url.includes('/recommandations/') ? { recommandations: [], suggestions: [{ code: 'change_date' }] }
        : url.includes('/disponibilite/') ? { disponible: true, lignes: [] } : page,
    }))
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await user.click(await screen.findByRole('button', { name: 'Chercher d’autres huileries' }))
    await screen.findByRole('heading', { name: 'Autres huileries disponibles' })
    await user.selectOptions(screen.getByRole('combobox'), 'ar')
    expect(await screen.findByRole('heading', { name: 'معاصر أخرى بمواعيد متاحة' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(screen.getByLabelText('البداية المطلوبة — بتوقيت تونس')).toHaveAttribute('dir', 'ltr')
    await waitFor(() => expect(fetcher.mock.calls.some(call => call[0].includes('/recommandations/')
      && call[1].headers['Accept-Language'] === 'ar')).toBe(true))
    await user.selectOptions(screen.getByRole('combobox'), 'en')
    expect(await screen.findByRole('heading', { name: 'Other available olive mills' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    await waitFor(() => expect(fetcher.mock.calls.some(call => call[0].includes('/recommandations/')
      && call[1].headers['Accept-Language'] === 'en')).toBe(true))
  })
})
