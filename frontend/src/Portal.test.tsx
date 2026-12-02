import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'
import { roleAllowsPath, safeReturn } from './features/auth/access'
import type { UserProfile } from './types'

const farmer: UserProfile = { id: 20, username: 'test-farmer', email: 'farmer@example.test', first_name: '', last_name: '',
  phone_number: '', role: 'agriculteur', preferred_language: 'fr', is_administrator: false }
const empty = { count: 0, next: null, previous: null, results: [] }
const stats = { reservations: 0, par_statut: {}, operations_terminees: 0, quantite_traitee_kg: '0', huileries_actives_accessibles: 0 }
const indicators = { ...stats, periode: { debut: '2027-01-01T00:00:00+01:00', fin: '2027-02-01T00:00:00+01:00', fuseau: 'Africa/Tunis' },
  inclure_fictives: false, provenance: { reservations_non_verifiees: 0, operations_non_verifiees: 0, reservations_fictives_exclues: 0 },
  durees: { operations_comparees: 0, prevues_total_minutes: 0, reelles_total_minutes: 0, prevues_moyenne_minutes: null, reelles_moyenne_minutes: null },
  occupation: { accessible: false, minutes_disponibles: 0, minutes_reservees: 0, taux_pct: null },
  pannes: { accessible: false, nombre: 0, minutes_indisponibles: 0, en_cours: 0 } }
const mill = { id: 1, nom: '[TEST] Huilerie publique', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '',
  statut: 'active', longitude: 10.76, latitude: 34.74, distance_km: null, capacite_totale_kg_h: 1000, nombre_lignes_actives: 1 }
const response = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data })
type Handler = (url: string, options?: RequestInit) => ReturnType<typeof response> | undefined
function mockApi(initial: UserProfile | null = null, extra?: Handler) {
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    const custom = extra?.(url, options); if (custom) return custom
    if (url === '/api/auth/session/') return response({ user: initial, csrfToken: 'csrf-test' })
    if (url === '/api/statistiques/') return response(stats)
    if (url.startsWith('/api/indicateurs/')) return response(indicators)
    if (url === '/api/predictions/etat/') return response({ production: { methode: 'formule', version: 'formule-v1' }, historique: { eligibles: 0, exclusions: {} } })
    if (url === '/api/huileries/1/') return response(mill)
    if (url.endsWith('/disponibilite/')) return response({ huilerie_id: 1, disponible: true, lignes: [{ ligne_id: 4, nom: 'Test ligne', disponible: true, debut_prevu: '2027-01-15T08:00:00Z', fin_prevue: '2027-01-15T09:45:00Z', duree_minutes: 105 }] })
    return response(empty)
  })
  vi.stubGlobal('fetch', fetcher); return fetcher
}
function LocationProbe() { const location = useLocation(); return <span data-testid="location">{location.pathname + location.search}</span> }
function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><App /><LocationProbe /></MemoryRouter></QueryClientProvider>)
  return client
}
async function login() {
  const user = userEvent.setup()
  const form = await screen.findByRole('form', { name: 'Se connecter' })
  await user.type(within(form).getByLabelText('Email ou nom d’utilisateur'), 'test-account')
  await user.type(within(form).getByLabelText('Mot de passe'), 'Test-password-928!')
  await user.click(within(form).getByRole('button', { name: 'Se connecter' }))
}
beforeEach(async () => { localStorage.clear(); await i18n.changeLanguage('fr') })

describe('Pages d’authentification et routing par rôle', () => {
  it.each(['agriculteur', 'proprietaire', 'agent', 'admin'] as const)('connecte le rôle %s vers son espace réel', async role => {
    mockApi(null, url => url === '/api/auth/connexion/' ? response({ user: { ...farmer, role }, csrfToken: 'rotated' }) : undefined)
    show('/connexion'); await login()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(role === 'agriculteur' ? /^\/$/ : `/app/${role}`))
    if (role === 'agriculteur') expect(await screen.findByRole('navigation', { name: 'Navigation principale' })).toBeVisible()
    else expect(await screen.findByRole('navigation', { name: 'Navigation de mon espace' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
  it('revient à une page privée autorisée après connexion sans charger ses données avant', async () => {
    const fetcher = mockApi(null, url => url === '/api/auth/connexion/' ? response({ user: farmer, csrfToken: 'new' }) : undefined)
    show('/reservations?statut=confirmee')
    await screen.findByRole('form', { name: 'Se connecter' })
    expect(fetcher.mock.calls.some(([url]) => url.startsWith('/api/reservations/'))).toBe(false)
    await login()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/reservations?statut=confirmee'))
    expect(await screen.findByText('Aucune réservation pour le moment.')).toBeVisible()
  })
  it.each(['/app/admin', '/administration'])('refuse %s à un agriculteur sans requête administrateur', async path => {
    const fetcher = mockApi(farmer); show(path)
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeVisible()
    expect(fetcher.mock.calls.some(([url]) => url.includes('/utilisateurs/') || url.includes('/predictions/'))).toBe(false)
  })
  it('redirige un superutilisateur de rôle agriculteur vers admin et bloque l’accueil marketing', async () => {
    mockApi({ ...farmer, is_administrator: true }); show('/')
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/app/admin'))
    expect(screen.queryByRole('link', { name: /Retour à l’accueil/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Se déconnecter' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: /chaque minute\s+compte\./ })).not.toBeInTheDocument()
  })
  it.each(['proprietaire', 'agent', 'admin'] as const)('n’affiche pas « Trouver une huilerie » dans la sidebar staff pour %s', async role => {
    mockApi({ ...farmer, role, first_name: 'Amine', last_name: 'Ben Ali', email: 'amine@example.test' })
    show(`/app/${role === 'admin' ? 'admin' : role}`)
    expect(await screen.findByRole('navigation', { name: 'Navigation de mon espace' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Trouver une huilerie' })).not.toBeInTheDocument()
    expect(screen.getByText('Amine Ben Ali')).toBeVisible()
    expect(screen.queryByText('amine@example.test')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Retour à l’accueil/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Navigation principale' })).not.toBeInTheDocument()
  })
  it('limite la navigation agriculteur au catalogue et aux réservations', async () => {
    mockApi(farmer); show('/')
    const nav = await screen.findByRole('navigation', { name: 'Navigation principale' })
    expect(within(nav).getByRole('link', { name: 'Trouver une huilerie' })).toBeVisible()
    expect(within(nav).getByRole('link', { name: 'Mes réservations' })).toBeVisible()
    expect(within(nav).queryByRole('link', { name: 'Planning journalier' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Opérations de trituration' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Gestion des huileries' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Utilisateurs' })).not.toBeInTheDocument()
  })
  it.each([
    ['proprietaire', { planning: true, operations: true, agents: true, users: false, admin: false }],
    ['agent', { planning: true, operations: true, agents: false, users: false, admin: false }],
    ['admin', { planning: false, operations: false, agents: false, users: true, admin: true }],
  ] as const)('adapte la sidebar métier au rôle %s', async (role, expected) => {
    mockApi({ ...farmer, role }); show(`/app/${role}`)
    const nav = await screen.findByRole('navigation', { name: 'Navigation de mon espace' })
    const has = (name: string) => Boolean(within(nav).queryByRole('link', { name }))
    expect(has('Planning journalier')).toBe(expected.planning)
    expect(has('Opérations de trituration')).toBe(expected.operations)
    expect(has('Agents')).toBe(expected.agents)
    expect(has('Utilisateurs')).toBe(expected.users)
    expect(has('Archives')).toBe(expected.users)
    expect(has('Supervision administrateur')).toBe(expected.admin)
    expect(has('Trouver une huilerie')).toBe(false)
  })
  it.each([
    ['/planning', 'agriculteur'],
    ['/operations', 'agriculteur'],
    ['/gestion', 'agriculteur'],
    ['/agents', 'agriculteur'],
    ['/agents', 'agent'],
    ['/administration', 'agent'],
  ] as const)('refuse %s au rôle %s', async (path, role) => {
    mockApi({ ...farmer, role }); show(path)
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeVisible()
  })
  it('applique la matrice roleAllowsPath', () => {
    const owner = { ...farmer, role: 'proprietaire' as const }
    const agent = { ...farmer, role: 'agent' as const }
    const admin = { ...farmer, role: 'admin' as const }
    expect(roleAllowsPath('/planning', farmer)).toBe(false)
    expect(roleAllowsPath('/operations', farmer)).toBe(false)
    expect(roleAllowsPath('/gestion', farmer)).toBe(false)
    expect(roleAllowsPath('/agents', farmer)).toBe(false)
    expect(roleAllowsPath('/reservations', farmer)).toBe(true)
    expect(roleAllowsPath('/huileries', farmer)).toBe(true)
    expect(roleAllowsPath('/planning', owner)).toBe(true)
    expect(roleAllowsPath('/agents', owner)).toBe(true)
    expect(roleAllowsPath('/agents', agent)).toBe(false)
    expect(roleAllowsPath('/planning', agent)).toBe(true)
    expect(roleAllowsPath('/administration', admin)).toBe(true)
    expect(roleAllowsPath('/administration', owner)).toBe(false)
  })
  it.each(['/app/agriculteur', '/tableau-de-bord'])('redirige l’ancien accès agriculteur %s vers l’accueil personnalisé', async path => {
    mockApi(farmer); show(path)
    expect(await screen.findByRole('heading', { level: 1 })).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent('/')
    expect(document.querySelector('.farmer-home')).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Navigation de mon espace' })).not.toBeInTheDocument()
  })
  it('utilise le même en-tête agriculteur sur les pages privées sans afficher la navigation historique en double', async () => {
    mockApi(farmer); show('/reservations')
    expect(await screen.findByRole('navigation', { name: 'Navigation principale' })).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Navigation de mon espace' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Menu du compte de test-farmer' })).toBeVisible()
  })
  it.each([
    ['proprietaire', 'Votre huilerie, en un regard.'],
    ['admin', 'Supervision administrateur'],
  ] as const)('conserve le dashboard %s', async (role, title) => {
    mockApi({ ...farmer, role }); show(`/app/${role}`)
    expect(await screen.findByRole('heading', { name: title })).toBeVisible()
    expect(screen.getByRole('navigation', { name: 'Navigation de mon espace' })).toBeVisible()
    expect(await screen.findByRole('heading', { name: 'Répartition par statut' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Volume d’activité' })).toBeVisible()
  })

  it('montre le bandeau KPI et la charge agent sur la vue d’ensemble agent', async () => {
    mockApi({ ...farmer, role: 'agent' }); show('/app/agent')
    expect(await screen.findByRole('heading', { name: 'Répartition par statut' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Charge opérationnelle' })).toBeVisible()
    expect(screen.getByLabelText('KPI')).toBeVisible()
  })
  it('rejette les retours externes, encodés, inconnus ou interdits', () => {
    for (const path of ['https://evil.test', '//evil.test', '/\\evil.test', '/%2f%2fevil.test', '/app/admin', '/administration', '/connexion', '/unknown', '/app/agriculteur/../admin']) {
      expect(safeReturn(path, farmer)).toBe('/')
    }
    expect(safeReturn('/huileries/1?quantite=1500&debut=2027-01-15T08%3A00%3A00Z', farmer)).toContain('/huileries/1?quantite=1500')
  })
  it('garde un échec de connexion sur sa page sans session inventée et efface le mot de passe', async () => {
    mockApi(null, url => url === '/api/auth/connexion/' ? response({ errors: [{ message: 'Identifiants invalides.', code: 'invalid_credentials' }] }, 403) : undefined)
    show('/connexion'); await login()
    expect(await screen.findByRole('alert')).toHaveTextContent('Identifiants invalides.')
    expect(screen.getByLabelText('Mot de passe')).toHaveValue('')
    expect(screen.getByTestId('location')).toHaveTextContent('/connexion')
  })
  it('valide la confirmation du mot de passe avant tout appel d’inscription', async () => {
    const fetcher = mockApi(); show('/inscription')
    const form = await screen.findByRole('form', { name: 'Créer un compte' })
    for (const [label, value] of [['Email ou nom d’utilisateur', 'new-user'], ['Adresse email', 'new@example.test'], ['Mot de passe', 'Password-928!'], ['Confirmer le mot de passe', 'other-password']]) {
      fireEvent.change(within(form).getByLabelText(label), { target: { value } })
    }
    await userEvent.click(within(form).getByRole('button', { name: 'Créer un compte' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Les mots de passe ne correspondent pas.')
    expect(fetcher.mock.calls.some(([url]) => url === '/api/auth/inscription/')).toBe(false)
    await userEvent.click(within(form).getAllByRole('button', { name: 'Afficher le mot de passe' })[0])
    expect(within(form).getByLabelText('Mot de passe')).toHaveAttribute('type', 'text')
  })
  it('renvoie vers une connexion lors de l’expiration effective de la session', async () => {
    let expired = false
    const fetcher = mockApi(farmer, url => {
      if (url === '/api/auth/session/' && expired) return response({ user: null, csrfToken: 'new' })
      if (url.startsWith('/api/reservations/')) { expired = true; return response({ errors: [{ message: 'Session expirée.', code: 'not_authenticated' }] }, 403) }
      return undefined
    })
    const client = show('/reservations')
    expect(await screen.findByRole('form', { name: 'Se connecter' })).toBeVisible()
    expect(fetcher.mock.calls.filter(([url]) => url === '/api/auth/session/').length).toBeGreaterThan(1)
    expect(client.getQueriesData({ queryKey: ['private'] }).every(([, value]) => value === undefined)).toBe(true)
  })
  it('attend la vérification de session avant tout contenu ou appel privé', async () => {
    let release: ((value: ReturnType<typeof response>) => void) | undefined
    const fetcher = vi.fn(async (url: string) => url === '/api/auth/session/'
      ? new Promise<ReturnType<typeof response>>(resolve => { release = resolve }) : response(empty))
    vi.stubGlobal('fetch', fetcher); show('/reservations')
    expect(screen.getByRole('status')).toHaveTextContent('Chargement…')
    expect(screen.queryByRole('navigation', { name: 'Navigation de mon espace' })).not.toBeInTheDocument()
    expect(fetcher.mock.calls).toHaveLength(1)
    await waitFor(() => expect(release).toBeDefined())
    release!(response({ user: null, csrfToken: 'test' }))
    expect(await screen.findByRole('form', { name: 'Se connecter' })).toBeVisible()
  })
  it('change le mot de passe via l’API existante avec CSRF sans persister ses valeurs', async () => {
    const fetcher = mockApi(farmer, url => url === '/api/auth/mot-de-passe/' ? response({}) : undefined)
    show('/profil')
    const form = await screen.findByRole('form', { name: 'Sécurité' })
    for (const [label, value] of [['Mot de passe actuel', 'Old-password-928!'], ['Nouveau mot de passe', 'New-password-731!'], ['Confirmer le mot de passe', 'New-password-731!']]) {
      fireEvent.change(within(form).getByLabelText(label), { target: { value } })
    }
    await userEvent.click(within(form).getByRole('button', { name: 'Changer le mot de passe' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Mot de passe modifié.')
    const options = fetcher.mock.calls.find(([url]) => url === '/api/auth/mot-de-passe/')![1]!
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'csrf-test' })
    expect(JSON.parse(options.body as string)).toEqual({ current_password: 'Old-password-928!', new_password: 'New-password-731!' })
    expect(within(form).getByLabelText('Mot de passe actuel')).toHaveValue('')
    expect(Object.keys(localStorage)).toEqual(['zitounet.language'])
  })
  it('conserve une erreur de déconnexion sans annoncer une sortie réussie', async () => {
    mockApi(farmer, url => url === '/api/auth/deconnexion/' ? response({ errors: [{ message: 'Serveur indisponible.', code: 'server_error' }] }, 500) : undefined)
    show('/reservations')
    await userEvent.click(await screen.findByRole('button', { name: 'Menu du compte de test-farmer' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Se déconnecter' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Serveur indisponible.')
    expect(screen.getByTestId('location')).toHaveTextContent('/reservations')
    expect(screen.getByRole('link', { name: 'Mon profil' })).toBeVisible()
  })
})

describe('Fiche publique et langues', () => {
  it('affiche le compteur de notifications réel, marque comme lu et change la langue depuis l’en-tête agriculteur', async () => {
    let read = false
    const notification = { id: 801, reservation_id: 51, code: 'booking_confirmed', message: 'Votre réservation est confirmée.',
      motif: '', created_at: '2027-01-10T08:00:00Z', lu_le: null }
    const fetcher = mockApi(farmer, (url, options) => {
      if (url === '/api/notifications/801/lire/') { read = true; return response({ ...notification, lu_le: '2027-01-10T09:00:00Z' }) }
      if (url.startsWith('/api/notifications/')) return response({ count: url.includes('non_lues=true') ? Number(!read) : 1,
        next: null, previous: null, results: read ? [{ ...notification, lu_le: '2027-01-10T09:00:00Z' }] : [notification] })
      return undefined
    })
    show('/')
    await screen.findByRole('button', { name: /Notifications/ })
    const navToggle = document.querySelector<HTMLButtonElement>('.farmer-nav-toggle')!
    fireEvent.click(navToggle)
    expect(navToggle).toHaveAttribute('aria-expanded', 'true')
    fireEvent.keyDown(document, { key: 'Escape', bubbles: true })
    expect(navToggle).toHaveAttribute('aria-expanded', 'false')
    const bell = await screen.findByRole('button', { name: 'Notifications internes, 1 non lue(s)' })
    expect(bell).toBeVisible()
    await userEvent.click(bell)
    expect(await screen.findByText(notification.message)).toBeVisible()
    expect(screen.getByText('Non lue')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    expect(bell).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(bell)
    await userEvent.click(bell)
    await userEvent.click(screen.getByRole('button', { name: 'Marquer comme lue' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Notifications internes, 1 non lue/ })).not.toBeInTheDocument())
    expect(fetcher.mock.calls.some(([url, options]) => url === '/api/notifications/801/lire/' && options?.method === 'POST')).toBe(true)
    await userEvent.click(screen.getByRole('button', { name: 'Menu du compte de test-farmer' }))
    expect(screen.getByRole('link', { name: 'Mon profil' })).toHaveAttribute('href', '/profil')
    fireEvent.pointerDown(document.body)
    expect(screen.getByRole('button', { name: 'Menu du compte de test-farmer' })).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Menu du compte de test-farmer' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Menu du compte de test-farmer' })).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(screen.getByRole('button', { name: 'Langue' }))
    await userEvent.click(screen.getByRole('option', { name: /العربية/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
  })
  it('reste publique et conserve quantité/horaire vers la connexion avant réservation', async () => {
    mockApi(); show('/huileries/1?quantite=1250&debut=2027-01-15T08%3A00%3A00Z')
    expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
    expect(screen.getByLabelText('Quantité estimée (kg)')).toHaveValue(1250)
    await userEvent.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Se connecter pour demander ce créneau' }))
    expect(await screen.findByRole('form', { name: 'Se connecter' })).toBeVisible()
    expect(screen.getByTestId('location').textContent).toContain('next=%2Fhuileries%2F1%3Fquantite%3D1250')
  })
  it('affiche une vraie page introuvable pour une huilerie absente', async () => {
    mockApi(null, url => url === '/api/huileries/1/' ? response({ errors: [] }, 404) : undefined)
    show('/huileries/1')
    expect(await screen.findByRole('heading', { name: 'Cette page est introuvable.' })).toBeVisible()
  })
  it('traduit les pages complètes en arabe RTL et anglais sans perdre la saisie', async () => {
    mockApi(); show('/connexion')
    fireEvent.change(await screen.findByLabelText('Email ou nom d’utilisateur'), { target: { value: 'test-name' } })
    await userEvent.click(screen.getByRole('button', { name: 'Langue' }))
    await userEvent.click(screen.getByRole('option', { name: /العربية/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(document.querySelector('#auth-username')).toHaveValue('test-name')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(i18n.t('auth:login'))
    await userEvent.click(screen.getByRole('button', { name: 'اللغة' }))
    await userEvent.click(screen.getByRole('option', { name: /English/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sign in')
    expect(document.querySelector('#auth-username')).toHaveValue('test-name')
  })
})
