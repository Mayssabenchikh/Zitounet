import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n, { languageKey } from './i18n'

const farmer = { id: 17, username: 'test-farmer', email: 'test@example.test', first_name: '', last_name: '',
  phone_number: '', role: 'agriculteur', preferred_language: 'fr' }
const mill = { id: 1, nom: '[TEST] Huilerie', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '',
  statut: 'active', longitude: 10.76, latitude: 34.74, distance_km: null,
  capacite_totale_kg_h: 1000, nombre_lignes_actives: 1 }
const millPage = { count: 1, next: null, previous: null, results: [mill] }
const booking = { id: 91, agriculteur_id: 17, huilerie_id: 1, huilerie_nom: mill.nom, ligne_id: 4, ligne_nom: 'Test ligne',
  quantite_estimee_kg: '1500.00', debut_prevu: '2027-01-15T08:00:00Z', fin_prevue: '2027-01-15T09:45:00Z',
  statut: 'en_attente', statut_libelle: 'En attente', expire_le: '2027-01-10T08:30:00Z', motif_decision: '' }
const available = { huilerie_id: 1, disponible: true, lignes: [{ ligne_id: 4, nom: 'Test ligne', disponible: true,
  code: 'available', message: '', debut_prevu: booking.debut_prevu, fin_prevue: booking.fin_prevue, duree_minutes: 105 }] }
const unavailable = { huilerie_id: 1, disponible: false, lignes: [] }
function response(data: unknown, status = 200) { return { ok: status < 400, status, json: async () => data } }
function show(route = '/huileries') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}><App /></MemoryRouter></QueryClientProvider>)
  return client
}
beforeEach(async () => { localStorage.clear(); await i18n.changeLanguage('fr') })

describe('Sessions et demandes de réservation', () => {
  it('connecte depuis une page avec CSRF, conserve la langue affichée et ne stocke aucun secret', async () => {
    const user = userEvent.setup()
    let signedIn = false
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/auth/session/') return response({ user: signedIn ? { ...farmer, preferred_language: 'ar' } : null, csrfToken: 'fresh-token' })
      if (url === '/api/auth/connexion/') { signedIn = true; return response({ user: { ...farmer, preferred_language: 'ar' }, csrfToken: 'rotated-token' }) }
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); show('/connexion?next=/huileries')
    const dialog = await screen.findByRole('form', { name: 'Se connecter' })
    await user.type(within(dialog).getByLabelText('Email ou nom d’utilisateur'), 'test-farmer')
    await user.type(within(dialog).getByLabelText('Mot de passe'), 'Test-password-987!')
    await user.click(within(dialog).getByRole('button', { name: 'Se connecter' }))
    await user.click(await screen.findByRole('button', { name: 'Menu du compte de test-farmer' }))
    expect(await screen.findByRole('link', { name: 'Mon profil' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const call = fetcher.mock.calls.find(call => call[0] === '/api/auth/connexion/')!
    const options = (call as unknown as [string, RequestInit])[1]
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'fresh-token', 'Accept-Language': 'fr' })
    expect(options.credentials).toBe('same-origin')
    expect(Object.keys(localStorage)).toEqual([languageKey])
  })

  it('limite le formulaire d’inscription aux rôles publics et transmet la langue choisie', async () => {
    const user = userEvent.setup()
    const fetcher = vi.fn(async (url: string) => url === '/api/auth/session/'
      ? response({ user: null, csrfToken: 'token' }) : url === '/api/auth/inscription/'
        ? response({ message: 'Created' }, 201) : response(millPage))
    vi.stubGlobal('fetch', fetcher); show('/inscription?next=/huileries')
    const dialog = await screen.findByRole('form', { name: 'Créer un compte' })
    const roles = within(dialog).getByRole('radiogroup', { name: 'Type de compte' })
    expect(within(roles).getAllByRole('button')).toHaveLength(2)
    await user.click(within(roles).getByRole('button', { name: /Propriétaire/ }))
    await user.type(within(dialog).getByLabelText('Email ou nom d’utilisateur'), 'test-owner')
    await user.type(within(dialog).getByLabelText('Adresse email'), 'owner@example.test')
    await user.type(within(dialog).getByLabelText('Mot de passe'), 'Test-password-987!')
    await user.type(within(dialog).getByLabelText('Confirmer le mot de passe'), 'Test-password-987!')
    await user.click(within(dialog).getByRole('button', { name: 'Créer un compte' }))
    expect(await screen.findByText('Consultez votre boite email pour activer votre compte.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Vous n’avez pas reçu le lien ? Renvoyer un email d’activation.' })).toHaveAttribute('href', '/activation-compte')
    expect(screen.queryByRole('link', { name: 'Mon profil' })).not.toBeInTheDocument()
    const options = (fetcher.mock.calls.find(call => call[0] === '/api/auth/inscription/') as unknown as [string, RequestInit])[1]
    expect(JSON.parse(options.body as string)).toMatchObject({ role: 'proprietaire', preferred_language: 'fr' })
  })

  it('active le compte avec le jeton placé dans le fragment et ne transmet que le jeton à l’API', async () => {
    const token = 'signed+activation/token'
    const fetcher = vi.fn(async (url: string) => url === '/api/auth/session/'
      ? response({ user: null, csrfToken: 'csrf' })
      : url === '/api/auth/activation/' ? response({ message: 'Active' }) : response(millPage))
    vi.stubGlobal('fetch', fetcher)
    show(`/activation-compte#token=${encodeURIComponent(token)}&lang=fr`)
    expect(await screen.findByText('Active')).toBeVisible()
    const call = fetcher.mock.calls.find(call => call[0] === '/api/auth/activation/') as unknown as [string, RequestInit]
    expect(JSON.parse(call[1].body as string)).toEqual({ token })
    expect(call[1].headers).toMatchObject({ 'X-CSRFToken': 'csrf' })
    expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', '/connexion')
  })

  it('affiche une demande en attente uniquement après la réponse serveur et conserve son accusé après actualisation', async () => {
    const user = userEvent.setup()
    let recorded = false
    let release: ((result: ReturnType<typeof response>) => void) | undefined
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/auth/session/') return response({ user: farmer, csrfToken: 'token' })
      if (url === '/api/reservations/') return new Promise<ReturnType<typeof response>>(resolve => { release = resolve })
      if (url.includes('/disponibilite/')) return response(recorded ? unavailable : available)
      if (url.includes('/recommandations/')) return response({ recommandations: [], suggestions: [] })
      if (/^\/api\/huileries\/\d+\/$/.test(url)) return response(mill)
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('link', { name: 'Voir la fiche' }))
    expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await user.click(await screen.findByRole('button', { name: 'Demander ce créneau' }))
    await waitFor(() => expect(release).toBeDefined())
    expect(screen.getByRole('button', { name: 'Envoi de la demande…' })).toBeDisabled()
    expect(screen.queryByText(/Demande n° 91 enregistrée/)).not.toBeInTheDocument()
    recorded = true; release!(response(booking, 201))
    expect(await screen.findByText(/Demande n° 91 enregistrée, en attente de confirmation/)).toBeVisible()
    expect(await screen.findByText('Huilerie saturée pour ce créneau')).toBeVisible()
    expect(screen.getByText(/Demande n° 91 enregistrée/)).toBeVisible()
    const options = (fetcher.mock.calls.find(call => call[0] === '/api/reservations/') as unknown as [string, RequestInit])[1]
    expect(JSON.parse(options.body as string)).toEqual({ ligne_id: 4, quantite_kg: '1500', debut_prevu: '2027-01-15T08:00:00.000Z' })
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'token' })
  })

  it('traite un conflit 409 sans réessai automatique ni fausse demande enregistrée', async () => {
    const user = userEvent.setup()
    let conflict = false
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/auth/session/') return response({ user: farmer, csrfToken: 'token' })
      if (url === '/api/reservations/') { conflict = true; return response({ errors: [{ message: 'Ce créneau est déjà réservé.', code: 'slot_conflict' }] }, 409) }
      if (url.includes('/disponibilite/')) return response(conflict ? unavailable : available)
      if (url.includes('/recommandations/')) return response({ recommandations: [], suggestions: [] })
      if (/^\/api\/huileries\/\d+\/$/.test(url)) return response(mill)
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('link', { name: 'Voir la fiche' }))
    expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await user.click(await screen.findByRole('button', { name: 'Demander ce créneau' }))
    expect(await screen.findByText('Huilerie saturée pour ce créneau')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('Ce créneau est déjà réservé.')
    expect(screen.queryByText(/Demande n°/)).not.toBeInTheDocument()
    expect(fetcher.mock.calls.filter(call => call[0] === '/api/reservations/')).toHaveLength(1)
  })

  it.each([201, 409])('actualise aussi le calendrier ouvert après une demande répondant %s', async status => {
    const user = userEvent.setup()
    let occupied = false
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/auth/session/') return response({ user: farmer, csrfToken: 'token' })
      if (url === '/api/reservations/') {
        occupied = true
        return status === 201 ? response(booking, status)
          : response({ errors: [{ message: 'Ce créneau est déjà réservé.', code: 'slot_conflict' }] }, status)
      }
      if (url.includes('/creneaux/')) return response({ huilerie_id: 1, verifie_le: '2027-01-10T08:00:00Z',
        creneaux: occupied ? [] : [{ ligne_id: 4, nom_ligne: 'Test ligne', debut_prevu: booking.debut_prevu,
          fin_prevue: booking.fin_prevue, duree_minutes: 105 }] })
      if (url.includes('/disponibilite/')) return response(occupied ? unavailable : available)
      if (url.includes('/recommandations/')) return response({ recommandations: [], suggestions: [] })
      if (/^\/api\/huileries\/\d+\/$/.test(url)) return response(mill)
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); show()
    await user.click(await screen.findByRole('link', { name: 'Voir la fiche' }))
    expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await user.click(await screen.findByRole('button', { name: 'Voir les créneaux disponibles' }))
    expect(await screen.findByRole('button', { name: 'Consulter ce créneau' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Demander ce créneau' }))
    expect(await screen.findByText('Huilerie saturée pour ce créneau')).toBeVisible()
    expect(await screen.findByText('Aucun créneau compatible dans cette période.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Consulter ce créneau' })).not.toBeInTheDocument()
    expect(fetcher.mock.calls.filter(([url]) => url.includes('/creneaux/'))).toHaveLength(2)
    expect(fetcher.mock.calls.filter(([url]) => url === '/api/reservations/')).toHaveLength(1)
    expect(Boolean(screen.queryByText(/Demande n° 91 enregistrée/))).toBe(status === 201)
  })

  it('annule une réservation via API et efface les données privées à la déconnexion', async () => {
    const user = userEvent.setup()
    let currentUser: typeof farmer | null = farmer
    let cancelled = false
    const fetcher = vi.fn(async (url: string) => {
      if (url === '/api/auth/session/') return response({ user: currentUser, csrfToken: 'token' })
      if (url === '/api/auth/deconnexion/') { currentUser = null; return response({ user: null, csrfToken: 'new' }) }
      if (url === '/api/reservations/91/annuler/') { cancelled = true; return response({ ...booking, statut: 'annulee' }) }
      if (url.startsWith('/api/reservations/?')) return response({ count: 1, next: null, previous: null,
        results: [{ ...booking, statut: cancelled ? 'annulee' : 'en_attente', statut_libelle: cancelled ? 'Annulée' : 'En attente' }] })
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); const client = show('/reservations')
    await user.click(await screen.findByRole('button', { name: 'Annuler cette réservation' }))
    expect(await screen.findByText('Annulée', { selector: 'span.badge' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Menu du compte de test-farmer' }))
    await user.click(screen.getByRole('button', { name: 'Se déconnecter' }))
    expect(await screen.findByRole('heading', { name: /De l'olivier\s+à l'huilerie,\s+chaque minute\s+compte\./ })).toBeVisible()
    expect(screen.queryByRole('heading', { name: mill.nom })).not.toBeInTheDocument()
    expect(client.getQueryData(['bookings', farmer.id, 1, 'fr'])).toBeUndefined()
    expect(client.getQueriesData({ queryKey: ['bookings'] }).every(([, data]) => data === undefined)).toBe(true)
    expect(client.getQueriesData({ queryKey: ['private'] }).every(([, data]) => data === undefined)).toBe(true)
    expect(Object.keys(localStorage)).toEqual([languageKey])
  })

  it('enregistre le profil et sa préférence arabe avec PATCH protégé', async () => {
    const user = userEvent.setup()
    let currentUser = { ...farmer }
    const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/auth/session/') return response({ user: currentUser, csrfToken: 'token' })
      if (url === '/api/auth/profil/') { currentUser = { ...currentUser, ...JSON.parse(options!.body as string) }; return response(currentUser) }
      return response(millPage)
    })
    vi.stubGlobal('fetch', fetcher); show('/profil')
    await user.selectOptions(await screen.findByLabelText('Langue préférée du compte'), 'ar')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('تم حفظ الملف الشخصي.')).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    const options = fetcher.mock.calls.find(call => call[0] === '/api/auth/profil/')![1]!
    expect(options.method).toBe('PATCH')
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'token' })
    expect(JSON.parse(options.body as string)).not.toHaveProperty('role')
  })
})
