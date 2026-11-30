import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'
import type { ManagedMill, UserProfile } from './types'

const owner: UserProfile = { id: 10, username: 'test-owner', email: 'owner@example.test', first_name: '', last_name: '',
  phone_number: '', role: 'proprietaire', preferred_language: 'fr', is_administrator: false }
const mill: ManagedMill = { id: 1, proprietaire_id: 10, nom: '[TEST] Huilerie de Sfax', adresse: 'Adresse fictive',
  gouvernorat: 'Sfax', telephone: '', statut: 'active', archivee_le: null, longitude: 10.76, latitude: 34.74,
  permissions: { gerer: true, operer: true, signaler_panne: true, gerer_membres: true } }
const line = { id: 4, huilerie_id: 1, nom: '[TEST] Ligne', capacite_kg_h: 1000, tampon_minutes: 15, active: true }
const booking = { id: 5, agriculteur_id: 30, huilerie_id: 1, huilerie_nom: mill.nom, ligne_id: 4, ligne_nom: line.nom,
  quantite_estimee_kg: '1500.00', debut_prevu: '2027-01-15T08:00:00Z', fin_prevue: '2027-01-15T09:45:00Z',
  statut: 'en_attente', statut_libelle: 'En attente', expire_le: '2027-01-14T08:00:00Z', motif_decision: '',
  actions_autorisees: ['confirmer', 'refuser', 'annuler', 'a-replanifier', 'replanifier'] }
const empty = { count: 0, next: null, previous: null, results: [] }
const page = <T,>(results: T[]) => ({ ...empty, count: results.length, results })
const stats = { reservations: 7, par_statut: { confirmee: 3 }, operations_terminees: 2,
  quantite_traitee_kg: '2300.50', huileries_actives_accessibles: 1 }
const indicators = { ...stats, periode: { debut: '2027-01-01T00:00:00+01:00', fin: '2027-02-01T00:00:00+01:00', fuseau: 'Africa/Tunis' },
  inclure_fictives: false, provenance: { reservations_non_verifiees: 7, operations_non_verifiees: 2, reservations_fictives_exclues: 1 },
  durees: { operations_comparees: 2, prevues_total_minutes: 210, reelles_total_minutes: 180, prevues_moyenne_minutes: 105, reelles_moyenne_minutes: 90 },
  occupation: { accessible: true, minutes_disponibles: 600, minutes_reservees: 105, taux_pct: 17.5 },
  pannes: { accessible: true, nombre: 1, en_cours: 0, minutes_indisponibles: 45 } }
const predictionStatus = { production: { methode: 'formule', version: 'formule-v1', modele_version: null },
  historique: { eligibles: 0, exclusions: {} }, derniere_evaluation_reelle: null, derniere_simulation: null }
function response(data: unknown, status = 200) { return { status, ok: status < 400, json: async () => data } }
type Handler = (url: string, options?: RequestInit) => Promise<ReturnType<typeof response>> | ReturnType<typeof response> | undefined
function mockApi(user: UserProfile | null = owner, handler?: Handler) {
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    const custom = handler?.(url, options)
    if (custom !== undefined) return custom
    if (url === '/api/auth/session/') return response({ user, csrfToken: 'test-csrf' })
    if (url === '/api/gestion/huileries/1/') return response(mill)
    if (url.startsWith('/api/gestion/huileries/?')) return response(page([mill]))
    if (url.startsWith('/api/gestion/huileries/1/lignes/')) return response(page([line]))
    if (url.startsWith('/api/gestion/huileries/1/horaires/')) return response(empty)
    if (url.startsWith('/api/gestion/huileries/1/membres/')) return response(empty)
    if (url.startsWith('/api/gestion/lignes/4/incidents/')) return response(empty)
    if (url.startsWith('/api/reservations/?')) return response(page([booking]))
    if (url === '/api/statistiques/') return response(stats)
    if (url.startsWith('/api/indicateurs/')) return response(indicators)
    if (url === '/api/predictions/etat/') return response(predictionStatus)
    if (url.startsWith('/api/notifications/')) return response(empty)
    if (url.startsWith('/api/auth/utilisateurs/')) return response(page([owner]))
    if (url.startsWith('/api/huileries/?')) return response(page([{ ...mill, capacite_totale_kg_h: 1000, nombre_lignes_actives: 1, distance_km: null }]))
    throw new Error(`Unexpected test URL: ${url}`)
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
function show(route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[route]}><App /></MemoryRouter></QueryClientProvider>)
  return client
}
function calls(fetcher: ReturnType<typeof mockApi>, path: string) { return fetcher.mock.calls.filter(([url]) => url === path) }
beforeEach(async () => { localStorage.clear(); await i18n.changeLanguage('fr') })

describe('Gestion et habilitations locales', () => {
  it('archive avec confirmation explicite et conserve l’état renvoyé par le serveur', async () => {
    const user = userEvent.setup(); let archived = false
    const archivedMill = { ...mill, statut: 'archivee' as const, archivee_le: '2026-11-21T12:00:00Z',
      permissions: { ...mill.permissions, gerer: false, gerer_membres: false, signaler_panne: false } }
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/huileries/1/archiver/' && options?.method === 'POST') {
        archived = true
        return response(archivedMill)
      }
      if (url === '/api/gestion/huileries/1/' && archived) return response(archivedMill)
      return undefined
    })
    show('/gestion/1')
    await waitFor(() => expect(calls(fetcher, '/api/gestion/huileries/1/')).toHaveLength(1))
    await user.click(await screen.findByRole('button', { name: 'Archiver cette huilerie' }))
    expect(screen.getByRole('button', { name: 'Confirmer l’archivage' })).toBeDisabled()
    await user.click(screen.getByLabelText(/Je confirme l’archivage/))
    await user.click(screen.getByRole('button', { name: 'Confirmer l’archivage' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Huilerie archivée le')
    expect(screen.queryByRole('button', { name: 'Archiver cette huilerie' })).not.toBeInTheDocument()
    const options = calls(fetcher, '/api/gestion/huileries/1/archiver/')[0][1]!
    expect(options.method).toBe('POST')
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
    expect(options.body).toBe('{}')
  })

  it('crée une huilerie par le formulaire sans forcer le statut ou le propriétaire', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi(owner, (url, options) => url === '/api/gestion/huileries/' && options?.method === 'POST'
      ? response({ ...mill, nom: '[TEST] Nouvelle', statut: 'brouillon' }, 201) : undefined)
    show('/gestion')
    await user.click(await screen.findByRole('button', { name: 'Ajouter une huilerie' }))
    const form = screen.getByRole('form', { name: 'Ajouter une huilerie' })
    fireEvent.change(within(form).getByLabelText('Nom de l’huilerie'), { target: { value: '[TEST] Nouvelle' } })
    await user.type(within(form).getByLabelText('Adresse'), 'Adresse fictive')
    await user.type(within(form).getByLabelText('Gouvernorat'), 'Sfax')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await screen.findByRole('heading', { name: 'Fiche de l’huilerie' })
    const options = calls(fetcher, '/api/gestion/huileries/')[0][1]!
    expect(JSON.parse(options.body as string)).toEqual({ nom: '[TEST] Nouvelle', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '' })
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
  })

  it('désactive une ligne via PATCH et affiche le résultat après réponse serveur', async () => {
    const user = userEvent.setup(); let active = true
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/lignes/4/') { active = false; return response({ ...line, active }) }
      if (url.startsWith('/api/gestion/huileries/1/lignes/')) return response(page([{ ...line, active }]))
      return undefined
    })
    show('/gestion/1')
    await user.click(await screen.findByRole('button', { name: 'Lignes de trituration' }))
    await user.click(await screen.findByRole('button', { name: 'Modifier la ligne' }))
    const form = screen.getByRole('form', { name: 'Modifier la ligne' })
    await user.click(within(form).getByLabelText('Actif'))
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText(/Inactif/)).toBeVisible()
    const options = calls(fetcher, '/api/gestion/lignes/4/')[0][1]!
    expect(options.method).toBe('PATCH')
    expect(JSON.parse(options.body as string)).toMatchObject({ capacite_kg_h: 1000, active: false })
  })

  it('respecte les droits locaux d’un agent et limite sa déclaration au type panne', async () => {
    const user = userEvent.setup()
    const agent = { ...owner, id: 12, role: 'agent' as const }
    const agentMill = { ...mill, permissions: { gerer: false, operer: true, signaler_panne: true, gerer_membres: false } }
    const fetcher = mockApi(agent, (url, options) => {
      if (url === '/api/gestion/huileries/1/') return response(agentMill)
      if (url === '/api/gestion/lignes/4/incidents/' && options?.method === 'POST') return response({ id: 20 }, 201)
      return undefined
    })
    show('/gestion/1')
    await user.click(await screen.findByRole('button', { name: 'Lignes de trituration' }))
    await screen.findByRole('heading', { name: line.nom })
    expect(screen.queryByRole('button', { name: 'Ajouter une ligne' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Équipe et habilitations' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pannes et indisponibilités' }))
    await user.click(await screen.findByRole('button', { name: 'Déclarer une indisponibilité' }))
    const form = screen.getByRole('form', { name: 'Déclarer une indisponibilité' })
    expect(within(within(form).getByLabelText('Nature de l’incident')).getAllByRole('option')).toHaveLength(1)
    await user.type(within(form).getByLabelText('Motif'), 'Panne fictive')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(calls(fetcher, '/api/gestion/lignes/4/incidents/')).toHaveLength(1))
    expect(JSON.parse(calls(fetcher, '/api/gestion/lignes/4/incidents/')[0][1]!.body as string)).toMatchObject({ nature: 'panne', motif: 'Panne fictive' })
  })

  it('affiche les outils de gestionnaire local même si le rôle global est agent', async () => {
    const user = userEvent.setup()
    mockApi({ ...owner, role: 'agent' }, (url) => url === '/api/gestion/huileries/1/'
      ? response({ ...mill, permissions: { ...mill.permissions, gerer_membres: false } }) : undefined)
    show('/gestion/1')
    expect(await screen.findByRole('button', { name: 'Modifier l’huilerie' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Lignes de trituration' }))
    expect(await screen.findByRole('button', { name: 'Ajouter une ligne' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Équipe et habilitations' })).not.toBeInTheDocument()
  })

  it('conserve une erreur de fermeture sans prétendre enregistrer puis accepte la correction', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/huileries/1/horaires/' && options?.method === 'POST') {
        const body = JSON.parse(options.body as string)
        return body.motif ? response({ id: 3 }, 201) : response({ errors: [{ message: 'Un motif est obligatoire.', code: 'required' }] }, 400)
      }
      return undefined
    })
    show('/gestion/1')
    await user.click(await screen.findByRole('button', { name: 'Horaires et fermetures' }))
    await user.click(screen.getByRole('button', { name: 'Ajouter un horaire' }))
    const form = screen.getByRole('form', { name: 'Ajouter un horaire' })
    await user.selectOptions(within(form).getByLabelText('Statut'), 'fermee')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Un motif est obligatoire.')
    expect(screen.queryByText('Modification enregistrée.')).not.toBeInTheDocument()
    await user.type(within(form).getByLabelText('Motif'), 'Fermeture fictive')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Ajouter un horaire' })).not.toBeInTheDocument())
    const body = JSON.parse(calls(fetcher, '/api/gestion/huileries/1/horaires/').at(-1)![1]!.body as string)
    expect(body).toMatchObject({ statut: 'fermee', motif: 'Fermeture fictive' })
    expect(body.debut).toMatch(/Z$/)
  })

  it('retire une habilitation et traduit les formulaires en arabe RTL puis anglais', async () => {
    const user = userEvent.setup(); let active = true
    const fetcher = mockApi(owner, (url) => {
      if (url === '/api/gestion/huileries/1/membres/12/retirer/') { active = false; return response({ active }) }
      if (url.startsWith('/api/gestion/huileries/1/membres/?')) return response(page([{ id: 2, utilisateur_id: 12,
        utilisateur_nom: '[TEST] Agent', role_local: 'agent', active, peut_signaler_panne: false }]))
      return undefined
    })
    show('/gestion/1')
    await user.click(await screen.findByRole('button', { name: 'Équipe et habilitations' }))
    await user.click(await screen.findByRole('button', { name: 'Retirer l’habilitation' }))
    expect(await screen.findByText(/Inactif/)).toBeVisible()
    fireEvent.change(screen.getByLabelText('Identifiant du compte'), { target: { value: '456' } })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Langue' }), 'ar')
    expect(await screen.findByRole('heading', { name: 'إسناد صلاحية أو تعديلها' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(screen.getByLabelText('معرّف الحساب')).toHaveAttribute('dir', 'ltr')
    expect(screen.getByLabelText('معرّف الحساب')).toHaveValue(456)
    await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => url.includes('/membres/?')
      && (options?.headers as Record<string, string>)['Accept-Language'] === 'ar')).toBe(true))
    await user.selectOptions(screen.getByRole('combobox', { name: 'اللغة' }), 'en')
    expect(await screen.findByRole('heading', { name: 'Grant or update membership' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })
})

describe('Réservations et supervision', () => {
  it('confirme selon les actions renvoyées par le serveur et actualise le statut', async () => {
    const user = userEvent.setup(); let confirmed = false
    const fetcher = mockApi(owner, (url) => {
      if (url === '/api/reservations/5/confirmer/') { confirmed = true; return response({ ...booking, statut: 'confirmee' }) }
      if (url.startsWith('/api/reservations/?')) return response(page([{ ...booking,
        statut: confirmed ? 'confirmee' : 'en_attente', statut_libelle: confirmed ? 'Confirmée' : 'En attente',
        actions_autorisees: confirmed ? [] : ['confirmer'] }]))
      return undefined
    })
    show('/reservations')
    await user.click(await screen.findByRole('button', { name: 'Confirmer' }))
    expect(await screen.findByText('Confirmée', { selector: 'span.badge' })).toBeVisible()
    expect(JSON.parse(calls(fetcher, '/api/reservations/5/confirmer/')[0][1]!.body as string)).toEqual({})
  })

  it('permet à un agent de terminer avec quantité réelle et observation sans choisir les dates réelles', async () => {
    const user = userEvent.setup(); let completed = false
    const fetcher = mockApi({ ...owner, role: 'agent' }, (url) => {
      if (url === '/api/reservations/5/terminer/') { completed = true; return response({ ...booking, statut: 'terminee' }) }
      if (url.startsWith('/api/reservations/?')) return response(page([{ ...booking, statut: completed ? 'terminee' : 'en_cours',
        statut_libelle: completed ? 'Terminée' : 'En cours', actions_autorisees: completed ? [] : ['terminer'] }]))
      return undefined
    })
    show('/reservations')
    await user.click(await screen.findByRole('button', { name: 'Terminer la trituration' }))
    const form = screen.getByRole('form', { name: 'Terminer la trituration' })
    fireEvent.change(within(form).getByLabelText('Quantité réelle (kg)'), { target: { value: '1475.50' } })
    await user.type(within(form).getByLabelText('Observation'), 'Mesure fictive')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Terminée', { selector: 'span.badge' })).toBeVisible()
    expect(JSON.parse(calls(fetcher, '/api/reservations/5/terminer/')[0][1]!.body as string))
      .toEqual({ quantite_reelle_kg: '1475.50', observation: 'Mesure fictive' })
  })

  it('filtre une journée en heure tunisienne avec une borne de fin pour inclure les rendez-vous traversant minuit', async () => {
    const user = userEvent.setup(); const fetcher = mockApi(); show('/planning?huilerie=1')
    fireEvent.change(await screen.findByLabelText('Journée — heure de Tunisie'), { target: { value: '2027-01-15' } })
    await user.click(screen.getByRole('button', { name: 'Appliquer les filtres' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.includes('2027-01-14'))).toBe(true))
    const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/reservations/?')).at(-1)![0], 'http://localhost')
    expect(url.searchParams.get('fin_apres')).toBe('2027-01-14T23:00:00.000Z')
    expect(url.searchParams.get('debut_avant')).toBe('2027-01-15T23:00:00.000Z')
    expect(url.searchParams.get('huilerie_id')).toBe('1')
  })

  it('refuse l’écran administrateur à un agriculteur sans appeler l’annuaire', async () => {
    const fetcher = mockApi({ ...owner, role: 'agriculteur' }); show('/administration')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeVisible()
    expect(fetcher.mock.calls.some(([url]) => url.includes('/utilisateurs/'))).toBe(false)
    expect(fetcher.mock.calls.some(([url]) => url.includes('/predictions/'))).toBe(false)
  })

  it('affiche les compteurs réels, pagine les utilisateurs et reconnaît un superutilisateur au rôle agriculteur', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi({ ...owner, role: 'agriculteur', is_administrator: true, can_access_admin: true }, (url) =>
      url === '/api/auth/utilisateurs/?page=1' ? response({ ...page([owner]), count: 21, next: '/api/auth/utilisateurs/?page=2' }) : undefined)
    show('/administration')
    expect(await screen.findByRole('heading', { name: 'Supervision administrateur' })).toBeVisible()
    expect(await screen.findByText(/2\s300,5/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'Ouvrir la gestion avancée des comptes' })).toHaveAttribute('href', '/admin/accounts/user/')
    await user.click(await screen.findByRole('button', { name: 'Suivant' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url === '/api/auth/utilisateurs/?page=2')).toBe(true))
    expect(Object.keys(localStorage)).toEqual(['zitounet.language'])
  })

  it('présente un accueil public sans charger les données privées', async () => {
    const fetcher = mockApi(null); show('/')
    expect(await screen.findByRole('heading', { name: /De l'olivier\s+à l'huilerie,\s+chaque minute\s+compte\./ })).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'Trouver une huilerie' })[0]).toHaveAttribute('href', '/huileries')
    expect(fetcher.mock.calls.some(([url]) => url.startsWith('/api/gestion/'))).toBe(false)
  })

  it('filtre les indicateurs en dates tunisiennes et exige un choix explicite pour les données fictives', async () => {
    const user = userEvent.setup(); const fetcher = mockApi(); show('/tableau-de-bord')
    const form = await screen.findByRole('form', { name: 'Choisir la période des indicateurs' })
    fireEvent.change(within(form).getByLabelText('Du — heure de Tunisie'), { target: { value: '2027-01-15' } })
    fireEvent.change(within(form).getByLabelText('Au inclus — heure de Tunisie'), { target: { value: '2027-01-16' } })
    await user.click(within(form).getByLabelText('Inclure les données fictives'))
    await user.click(within(form).getByRole('button', { name: 'Actualiser les indicateurs' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.includes('inclure_fictives=true'))).toBe(true))
    const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/indicateurs/?')).at(-1)![0], 'http://localhost')
    expect(url.searchParams.get('debut')).toBe('2027-01-14T23:00:00.000Z')
    expect(url.searchParams.get('fin')).toBe('2027-01-16T23:00:00.000Z')
  })

  it('ne transforme pas une occupation ou une durée absente en zéro', async () => {
    mockApi(owner, url => url === '/api/indicateurs/' ? response({ ...indicators,
      occupation: { ...indicators.occupation, taux_pct: null },
      durees: { ...indicators.durees, operations_comparees: 0, prevues_moyenne_minutes: null, reelles_moyenne_minutes: null } }) : undefined)
    show('/tableau-de-bord')
    const label = await screen.findByText('Occupation planifiée (%)')
    expect(within(label.closest('div')!).getByText('Non calculable')).toBeVisible()
    expect(within(screen.getByText('Durée réelle moyenne (min)').closest('div')!).getByText('Non calculable')).toBeVisible()
  })

  it('conserve la période saisie pendant le passage en arabe RTL puis en anglais', async () => {
    const user = userEvent.setup(); mockApi(); show('/tableau-de-bord')
    fireEvent.change(await screen.findByLabelText('Du — heure de Tunisie'), { target: { value: '2027-01-15' } })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Langue' }), 'ar')
    expect(await screen.findByRole('heading', { name: 'مؤشرات الفترة' })).toBeVisible()
    expect(screen.getByLabelText('من — توقيت تونس')).toHaveValue('2027-01-15')
    expect(document.documentElement.dir).toBe('rtl')
    await user.selectOptions(screen.getByRole('combobox'), 'en')
    expect(await screen.findByRole('heading', { name: 'Period indicators' })).toBeVisible()
    expect(screen.getByLabelText('From — Tunisia time')).toHaveValue('2027-01-15')
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('marque une notification de confirmation comme lue après la réponse du serveur', async () => {
    const user = userEvent.setup(); let read = false
    const fetcher = mockApi(owner, url => {
      if (url === '/api/notifications/21/lire/') { read = true; return response({ id: 21, lu_le: '2027-01-15T08:01:00Z' }) }
      if (url.startsWith('/api/notifications/')) return response(page([{ id: 21, reservation_id: 5, code: 'confirmation',
        message: 'La réservation #5 est confirmée.', motif: '', created_at: '2027-01-15T08:00:00Z',
        lu_le: read ? '2027-01-15T08:01:00Z' : null, proposition: {} }]))
      return undefined
    })
    show('/app/proprietaire')
    expect(await screen.findByRole('heading', { name: 'Votre huilerie, en un regard.' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /Notifications internes/ }))
    expect(await screen.findByRole('region', { name: 'Notifications internes' })).toBeVisible()
    expect(await screen.findByText('La réservation #5 est confirmée.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Marquer comme lue' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Marquer comme lue' })).not.toBeInTheDocument())
    expect(calls(fetcher, '/api/notifications/21/lire/')[0][1]?.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
  })

  it('enregistre une proposition privée avec CSRF puis ouvre son créneau sans réserver', async () => {
    const user = userEvent.setup()
    const proposal = { huilerie_id: 1, huilerie_nom: mill.nom, ligne_id: 4, quantite_kg: '1500.00',
      debut_prevu: '2027-01-15T10:30:00Z', fin_prevue: '2027-01-15T12:15:00Z', duree_minutes: 105,
      verifie_le: '2027-01-01T08:00:00Z' }
    const fetcher = mockApi(owner, url => {
      if (url.startsWith('/api/reservations/?')) return response(page([{ ...booking, statut: 'a_replanifier', actions_autorisees: ['replanifier'] }]))
      if (url === '/api/reservations/5/alternatives/') return response({ id: 20, proposition: proposal })
      if (url === '/api/huileries/1/') return response({ ...mill, statut: 'active', distance_km: null, capacite_totale_kg_h: 1000, nombre_lignes_actives: 1 })
      return undefined
    })
    show('/reservations')
    await user.click(await screen.findByRole('button', { name: 'Rechercher une alternative' }))
    const form = screen.getByRole('form', { name: 'Rechercher une alternative' })
    fireEvent.change(within(form).getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await screen.findByText('Proposition enregistrée dans les notifications.')
    expect(calls(fetcher, '/api/reservations/5/alternatives/')[0][1]?.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
    await user.click(screen.getByRole('link', { name: 'Consulter le créneau proposé' }))
    await waitFor(() => expect(screen.getByLabelText('Début souhaité — heure de Tunisie')).toHaveValue('2027-01-15T11:30'))
    expect(screen.getByLabelText('Quantité estimée (kg)')).toHaveValue(1500)
    expect(calls(fetcher, '/api/reservations/')).toHaveLength(0)
  })

  it('sépare une simulation des données réelles insuffisantes sans afficher de fausse précision', async () => {
    const evaluation = { version: 'test-version', created_at: '2027-01-15T08:00:00Z', source: 'reelle', statut: 'insuffisant',
      rapport: { total_eligible: 0, entrainement: 0, validation: 0, purge: 0, mae_minutes: null,
        mae_reference_minutes: null, mae_arrondie_minutes: null, activation_autorisee: false } }
    mockApi({ ...owner, role: 'admin', is_administrator: true }, url => url === '/api/predictions/etat/'
      ? response({ ...predictionStatus, derniere_evaluation_reelle: evaluation,
        derniere_simulation: { ...evaluation, source: 'simulation', statut: 'evalue', rapport: { ...evaluation.rapport,
          entrainement: 127, validation: 32, mae_minutes: 4.12, mae_reference_minutes: 9.5, mae_arrondie_minutes: 8.25 } } }) : undefined)
    show('/administration')
    const real = await screen.findByRole('heading', { name: 'Évaluation sur données réelles' })
    const realReport = within(real.closest('article')!)
    expect(realReport.getByText(/Historique insuffisant/)).toBeVisible()
    expect(realReport.getByText('Erreur moyenne non mesurable avec cet historique.')).toBeVisible()
    expect(realReport.queryByText('0 min')).not.toBeInTheDocument()
    const simulation = within(screen.getByRole('heading', { name: 'Simulation — données fictives uniquement' }).closest('article')!)
    expect(simulation.getByText('4,12 min')).toBeVisible()
    expect(screen.getByText('Créneaux : formule de référence active.')).toBeVisible()
  })

  it('traduit le suivi des durées en arabe RTL puis en anglais et renouvelle la requête', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi({ ...owner, role: 'admin', is_administrator: true })
    show('/administration')
    await screen.findByRole('heading', { name: 'Estimation des durées' })
    await user.selectOptions(screen.getByRole('combobox', { name: 'Langue' }), 'ar')
    expect(await screen.findByRole('heading', { name: 'تقدير مدد العصر' })).toBeVisible()
    expect(document.documentElement.dir).toBe('rtl')
    await waitFor(() => expect(calls(fetcher, '/api/predictions/etat/').some(([, options]) =>
      (options?.headers as Record<string, string>)?.['Accept-Language'] === 'ar')).toBe(true))
    await user.selectOptions(screen.getByRole('combobox'), 'en')
    expect(await screen.findByRole('heading', { name: 'Duration estimates' })).toBeVisible()
    expect(document.documentElement.dir).toBe('ltr')
  })

  it('affiche un refus serveur du suivi des durées sans conserver un état de réussite', async () => {
    mockApi({ ...owner, role: 'admin', is_administrator: true }, url => url === '/api/predictions/etat/'
      ? response({ errors: [{ message: 'Accès révoqué', code: 'permission_denied' }] }, 403) : undefined)
    show('/administration')
    expect(await screen.findByText('Accès révoqué')).toBeVisible()
    expect(screen.queryByText('Créneaux : formule de référence active.')).not.toBeInTheDocument()
  })

  it('consulte des créneaux vérifiés puis reprend l’horaire choisi sans créer de réservation', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi(null, (url) => {
      if (url.includes('/disponibilite/')) return response({ disponible: false, lignes: [] })
      if (url.includes('/recommandations/')) return response({ recommandations: [], suggestions: [] })
      if (url.includes('/creneaux/')) return response({ huilerie_id: 1, verifie_le: '2027-01-01T08:00:00Z', creneaux: [
        { ligne_id: 4, nom_ligne: line.nom, debut_prevu: '2027-01-15T10:30:00Z', fin_prevue: '2027-01-15T12:15:00Z', duree_minutes: 105 },
      ] })
      return undefined
    })
    show('/huileries')
    await user.click(await screen.findByRole('button', { name: 'Consulter les créneaux' }))
    fireEvent.change(screen.getByLabelText('Début souhaité — heure de Tunisie'), { target: { value: '2027-01-15T09:00' } })
    await user.click(screen.getByRole('button', { name: 'Vérifier ce créneau' }))
    await user.click(await screen.findByRole('button', { name: 'Voir les créneaux disponibles' }))
    await user.click(await screen.findByRole('button', { name: 'Consulter ce créneau' }))
    expect(screen.getByLabelText('Début souhaité — heure de Tunisie')).toHaveValue('2027-01-15T11:30')
    await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => url.includes('/disponibilite/')
      && JSON.parse(options!.body as string).debut_prevu === '2027-01-15T10:30:00Z')).toBe(true))
    expect(fetcher.mock.calls.some(([url]) => url === '/api/reservations/')).toBe(false)
  })
})
