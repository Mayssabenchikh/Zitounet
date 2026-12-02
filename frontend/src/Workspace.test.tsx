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
    if (url.startsWith('/api/gestion/huileries/1/agents-disponibles/')) {
      return response({ count: 1, results: [{ id: 12, username: 'agent.test', deja_habilite: true }] })
    }
    if (url.startsWith('/api/gestion/agents/')) return response(empty)
    if (url.startsWith('/api/gestion/lignes/4/incidents/')) return response(empty)
    if (url.startsWith('/api/reservations/?')) return response(page([booking]))
    if (url === '/api/statistiques/') return response(stats)
    if (url.startsWith('/api/indicateurs/')) return response(indicators)
    if (url === '/api/predictions/etat/') return response(predictionStatus)
    if (url.startsWith('/api/notifications/')) return response(empty)
    if (url.startsWith('/api/auth/utilisateurs/')) return response(page([owner]))
    if (/^\/api\/huileries\/\d+\/$/.test(url)) {
      return response({ ...mill, capacite_totale_kg_h: 1000, nombre_lignes_actives: 1, distance_km: null })
    }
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
    expect(await screen.findByRole('form', { name: 'Fiche de l’huilerie' })).toBeVisible()
    const options = calls(fetcher, '/api/gestion/huileries/')[0][1]!
    expect(JSON.parse(options.body as string)).toEqual({ nom: '[TEST] Nouvelle', adresse: 'Adresse fictive', gouvernorat: 'Sfax', telephone: '' })
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
  })

  it('liste les huileries avec pagination fixe', async () => {
    const fetcher = mockApi()
    show('/gestion')
    expect(await screen.findByRole('heading', { name: '[TEST] Huilerie de Sfax' })).toBeVisible()
    const link = screen.getByRole('link', { name: 'Consulter [TEST] Huilerie de Sfax' })
    expect(link).toHaveAttribute('href', '/gestion/1')
    expect(screen.queryByRole('link', { name: 'Fiche de l’huilerie' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lignes de trituration' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Gestion des huileries' })).toBeVisible()
    expect(screen.getByText('Total : 1')).toBeVisible()
    await waitFor(() => expect(calls(fetcher, '/api/gestion/huileries/?page=1')).toHaveLength(1))
  })

  it('envoie la photo d’huilerie en multipart depuis la fiche', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/huileries/1/photo/' && options?.method === 'POST') {
        expect(options.body).toBeInstanceOf(FormData)
        expect((options.body as FormData).get('photo')).toBeInstanceOf(File)
        return response({ ...mill, photo_url: '/media/huileries/test.jpg' })
      }
      return undefined
    })
    show('/gestion/1')
    const input = await screen.findByLabelText('Ajouter une photo')
    const file = new File([new Uint8Array([1, 2, 3])], 'huilerie.jpg', { type: 'image/jpeg' })
    await user.upload(input, file)
    await waitFor(() => expect(calls(fetcher, '/api/gestion/huileries/1/photo/')).toHaveLength(1))
    expect(calls(fetcher, '/api/gestion/huileries/1/photo/')[0][1]!.headers).toMatchObject({ 'X-CSRFToken': 'test-csrf' })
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
    const form = await screen.findByRole('form', { name: 'Modifier la ligne' })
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
    expect(await screen.findByText(line.nom)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Ajouter une ligne' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Équipe et habilitations' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Marquer une panne' }))
    const form = await screen.findByRole('form', { name: 'Déclarer une indisponibilité' })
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
    expect(await screen.findByRole('form', { name: 'Fiche de l’huilerie' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Archiver cette huilerie' })).toBeVisible()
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
    const form = await screen.findByRole('form', { name: 'Ajouter un horaire' })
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
        utilisateur_nom: 'agent.test', role_local: 'agent', active, peut_signaler_panne: false }]))
      if (url.startsWith('/api/gestion/huileries/1/agents-disponibles/')) {
        return response({ count: 1, results: [{ id: 12, username: 'agent.test', deja_habilite: true }] })
      }
      return undefined
    })
    show('/gestion/1')
    await user.click(await screen.findByRole('button', { name: 'Équipe et habilitations' }))
    expect(screen.queryByRole('link', { name: 'Créer un compte agent dans le menu Utilisateurs' })).not.toBeInTheDocument()
    expect(await screen.findByText('agent.test')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Retirer l’habilitation' }))
    expect(await screen.findByText('Aucun agent lié pour le moment.')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Rattacher un agent existant' }))
    const attachFr = await screen.findByRole('form', { name: 'Rattacher un agent existant' })
    expect(within(attachFr).getByLabelText('Nom d’utilisateur de l’agent')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Fermer' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Rattacher un agent existant' })).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Langue' }))
    await user.click(screen.getByRole('option', { name: /العربية/ }))
    await user.click(await screen.findByRole('button', { name: 'ربط عون موجود' }))
    const attachAr = await screen.findByRole('form', { name: 'ربط عون موجود' })
    expect(document.documentElement).toHaveAttribute('dir', 'rtl')
    expect(within(attachAr).getByLabelText('اسم مستخدم العون')).toBeVisible()
    await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) => url.includes('/membres/?')
      && (options?.headers as Record<string, string>)['Accept-Language'] === 'ar')).toBe(true))
    await user.click(screen.getByRole('button', { name: 'إغلاق' }))
    await waitFor(() => expect(screen.queryByRole('form', { name: 'ربط عون موجود' })).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'اللغة' }))
    await user.click(screen.getByRole('option', { name: /English/ }))
    await user.click(await screen.findByRole('button', { name: 'Link an existing agent' }))
    expect(await screen.findByRole('form', { name: 'Link an existing agent' })).toBeVisible()
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
  })

  it('crée un compte agent depuis le tableau /agents via popup', async () => {
    const user = userEvent.setup()
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/agents/' && options?.method === 'POST') {
        return response({ id: 99, username: 'nouvel.agent', email: 'agent@example.test', first_name: '',
          last_name: '', phone_number: '', role: 'agent' }, 201)
      }
      if (url.startsWith('/api/gestion/agents/?')) {
        return response(page([{ id: 12, username: 'agent.test', email: 'a@example.test', first_name: 'Aziz',
          last_name: 'Ben', phone_number: '', role: 'agent' }]))
      }
      return undefined
    })
    show('/agents')
    expect(await screen.findByRole('heading', { name: 'Comptes agents' })).toBeVisible()
    expect(await screen.findByRole('table')).toBeVisible()
    expect(screen.getByRole('cell', { name: 'agent.test' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Ajouter un agent' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument()
    fireEvent.change(within(dialog).getByLabelText('Nom d’utilisateur'), { target: { value: 'nouvel.agent' } })
    fireEvent.change(within(dialog).getByLabelText('Adresse email'), { target: { value: 'agent@example.test' } })
    fireEvent.change(within(dialog).getByLabelText('Mot de passe'), { target: { value: 'MotDePasseFort1!' } })
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(calls(fetcher, '/api/gestion/agents/').some(([, options]) => options?.method === 'POST')).toBe(true))
    const body = JSON.parse(calls(fetcher, '/api/gestion/agents/').find(([, options]) => options?.method === 'POST')![1]!.body as string)
    expect(body).toMatchObject({ username: 'nouvel.agent', email: 'agent@example.test' })
  })

  it('affiche les détails puis modifie un agent', async () => {
    const user = userEvent.setup()
    let current = { id: 12, username: 'agent.test', email: 'a@example.test', first_name: 'Aziz',
      last_name: 'Ben', phone_number: '', role: 'agent' }
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/agents/12/' && options?.method === 'PATCH') {
        current = { ...current, ...JSON.parse(String(options.body)) }
        return response(current)
      }
      if (url.startsWith('/api/gestion/agents/?')) return response(page([current]))
      return undefined
    })
    show('/agents')
    expect(await screen.findByRole('cell', { name: 'agent.test' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Détails' }))
    const details = await screen.findByRole('dialog')
    expect(within(details).getByRole('heading', { name: 'Détails de l’agent' })).toBeVisible()
    expect(within(details).getByText('a@example.test')).toBeVisible()
    await user.click(within(details).getByRole('button', { name: 'Modifier l’agent' }))
    const edit = await screen.findByRole('dialog')
    fireEvent.change(within(edit).getByLabelText('Prénom'), { target: { value: 'Aziza' } })
    await user.click(within(edit).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(calls(fetcher, '/api/gestion/agents/12/').some(([, options]) => options?.method === 'PATCH')).toBe(true))
    expect(await screen.findByRole('cell', { name: 'Aziza' })).toBeVisible()
  })

  it('désactive un compte agent depuis le tableau', async () => {
    const user = userEvent.setup()
    let active = true
    const fetcher = mockApi(owner, (url, options) => {
      if (url === '/api/gestion/agents/12/desactiver/' && options?.method === 'POST') {
        active = false
        return response({ id: 12, username: 'agent.test', email: 'a@example.test', first_name: '',
          last_name: '', phone_number: '', role: 'agent' })
      }
      if (url.startsWith('/api/gestion/agents/?')) {
        return response(page(active ? [{ id: 12, username: 'agent.test', email: 'a@example.test', first_name: '',
          last_name: '', phone_number: '', role: 'agent' }] : []))
      }
      return undefined
    })
    show('/agents')
    expect(await screen.findByRole('cell', { name: 'agent.test' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))
    await user.click(screen.getByRole('button', { name: 'Confirmer la suppression' }))
    await waitFor(() => expect(calls(fetcher, '/api/gestion/agents/12/desactiver/')).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole('cell', { name: 'agent.test' })).not.toBeInTheDocument())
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
    await user.click(await screen.findByRole('button', { name: 'Gérer' }))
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
    await user.click(await screen.findByRole('button', { name: 'Gérer' }))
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
    await user.click(screen.getByRole('button', { name: 'Filtrer' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.includes('2027-01-14'))).toBe(true))
    const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/reservations/?')).at(-1)![0], 'http://localhost')
    expect(url.searchParams.get('fin_apres')).toBe('2027-01-14T23:00:00.000Z')
    expect(url.searchParams.get('debut_avant')).toBe('2027-01-15T23:00:00.000Z')
    expect(url.searchParams.get('huilerie_id')).toBe('1')
  })

  it('applique immédiatement le filtre statut sur les réservations et affiche le résumé', async () => {
    const user = userEvent.setup(); const fetcher = mockApi(); show('/reservations')
    expect(await screen.findByText(/Affichage : toutes les réservations/)).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Statut'), 'confirmee')
    await waitFor(() => {
      const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/reservations/?')).at(-1)![0], 'http://localhost')
      expect(url.searchParams.get('statut')).toBe('confirmee')
    })
    expect(screen.getByText(/Affichage : statut « Confirmée »/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Effacer les filtres' }))
    await waitFor(() => {
      const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/reservations/?')).at(-1)![0], 'http://localhost')
      expect(url.searchParams.get('statut')).toBeNull()
    })
  })

  it('refuse l’écran administrateur à un agriculteur sans appeler l’annuaire', async () => {
    const fetcher = mockApi({ ...owner, role: 'agriculteur' }); show('/administration')
    expect(await screen.findByRole('heading', { name: 'Accès non autorisé' })).toBeVisible()
    expect(fetcher.mock.calls.some(([url]) => url.includes('/utilisateurs/'))).toBe(false)
    expect(fetcher.mock.calls.some(([url]) => url.includes('/predictions/'))).toBe(false)
  })

  it('affiche les compteurs réels sur la supervision et reconnaît un superutilisateur au rôle agriculteur', async () => {
    mockApi({ ...owner, role: 'agriculteur', is_administrator: true, can_access_admin: true })
    show('/administration')
    expect(await screen.findByRole('heading', { name: 'Supervision administrateur' })).toBeVisible()
    expect(await screen.findByText(/2\s300,5/)).toBeVisible()
    expect(await screen.findByRole('heading', { name: 'Répartition par statut' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Volume d’activité' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Indicateurs de période' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Ouvrir la gestion avancée des comptes' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Estimation des durées' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Créer un utilisateur' })).not.toBeInTheDocument()
    expect(Object.keys(localStorage)).toEqual(['zitounet.language'])
  })

  it('gère les utilisateurs sur une page dédiée style agents, avec tous les rôles', async () => {
    const user = userEvent.setup()
    const created = {
      id: 99, username: 'nouveau-proprio', email: 'nouveau@example.test', first_name: 'Nour', last_name: 'Ben',
      phone_number: '', role: 'proprietaire' as const, preferred_language: 'fr' as const,
      is_active: true, is_administrator: false, can_access_admin: false,
    }
    const fetcher = mockApi({ ...owner, role: 'admin', is_administrator: true }, (url, options) => {
      if (url.startsWith('/api/auth/utilisateurs/?page=')) {
        return response({ ...page([{ ...owner, role: 'admin' as const, is_administrator: true }]), count: 1 })
      }
      if (url === '/api/auth/utilisateurs/' && options?.method === 'POST') return response(created, 201)
      return undefined
    })
    show('/utilisateurs')
    expect(await screen.findByRole('heading', { name: 'Gestion des utilisateurs' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Créer un utilisateur' }))
    const form = await screen.findByRole('form', { name: 'Créer un utilisateur' })
    expect(within(form).getByLabelText('Rôle')).toBeVisible()
    expect(within(form).getByRole('option', { name: 'Agriculteur' })).toBeInTheDocument()
    expect(within(form).getByRole('option', { name: 'Propriétaire' })).toBeInTheDocument()
    expect(within(form).getByRole('option', { name: 'Agent' })).toBeInTheDocument()
    expect(within(form).getByRole('option', { name: 'Administrateur' })).toBeInTheDocument()
    await user.type(within(form).getByLabelText('Nom d’utilisateur'), 'nouveau-proprio')
    await user.type(within(form).getByLabelText('Adresse email'), 'nouveau@example.test')
    await user.type(within(form).getByLabelText('Mot de passe'), 'Admin-create-94721!')
    await user.selectOptions(within(form).getByLabelText('Rôle'), 'proprietaire')
    await user.click(within(form).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url, options]) =>
      url === '/api/auth/utilisateurs/' && options?.method === 'POST')).toBe(true))
    const body = JSON.parse(String(fetcher.mock.calls.find(([url, options]) =>
      url === '/api/auth/utilisateurs/' && options?.method === 'POST')?.[1]?.body))
    expect(body).toMatchObject({ username: 'nouveau-proprio', role: 'proprietaire', email: 'nouveau@example.test' })
  })

  it('présente un accueil public sans charger les données privées', async () => {
    const fetcher = mockApi(null); show('/')
    expect(await screen.findByRole('heading', { name: /De l'olivier\s+à l'huilerie,\s+chaque minute\s+compte\./ })).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'Trouver une huilerie' })[0]).toHaveAttribute('href', '/huileries')
    expect(fetcher.mock.calls.some(([url]) => url.startsWith('/api/gestion/'))).toBe(false)
  })

  it('filtre les indicateurs en dates tunisiennes sans option données fictives', async () => {
    const user = userEvent.setup(); const fetcher = mockApi(); show('/tableau-de-bord')
    const form = await screen.findByRole('form', { name: 'Choisir la période des indicateurs' })
    expect(within(form).queryByLabelText('Inclure les données fictives')).not.toBeInTheDocument()
    fireEvent.change(within(form).getByLabelText('Du — heure de Tunisie'), { target: { value: '2027-01-15' } })
    fireEvent.change(within(form).getByLabelText('Au inclus — heure de Tunisie'), { target: { value: '2027-01-16' } })
    await user.click(within(form).getByRole('button', { name: 'Actualiser les indicateurs' }))
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url.startsWith('/api/indicateurs/?'))).toBe(true))
    const url = new URL(fetcher.mock.calls.filter(([url]) => url.startsWith('/api/indicateurs/?')).at(-1)![0], 'http://localhost')
    expect(url.searchParams.get('debut')).toBe('2027-01-14T23:00:00.000Z')
    expect(url.searchParams.get('fin')).toBe('2027-01-16T23:00:00.000Z')
    expect(url.searchParams.get('inclure_fictives')).toBeNull()
  })

  it('ne transforme pas une occupation ou une durée absente en zéro', async () => {
    mockApi(owner, url => url.startsWith('/api/indicateurs/') ? response({ ...indicators,
      occupation: { ...indicators.occupation, accessible: true, taux_pct: null },
      durees: { ...indicators.durees, operations_comparees: 0, prevues_moyenne_minutes: null, reelles_moyenne_minutes: null } }) : undefined)
    show('/tableau-de-bord')
    const label = await screen.findByText('Occupation planifiée (%)')
    expect(within(label.closest('div')!).getByText('Non calculable')).toBeVisible()
    expect(within(screen.getByText('Durée réelle moyenne (min)').closest('div')!).getByText('Non calculable')).toBeVisible()
  })

  it('conserve la période saisie pendant le passage en arabe RTL puis en anglais', async () => {
    const user = userEvent.setup(); mockApi(); show('/tableau-de-bord')
    fireEvent.change(await screen.findByLabelText('Du — heure de Tunisie'), { target: { value: '2027-01-15' } })
    await user.click(screen.getByRole('button', { name: 'Langue' }))
    await user.click(screen.getByRole('option', { name: /العربية/ }))
    expect(await screen.findByRole('heading', { name: 'مؤشرات الفترة' })).toBeVisible()
    expect(screen.getByLabelText('من — توقيت تونس')).toHaveValue('2027-01-15')
    expect(document.documentElement.dir).toBe('rtl')
    await user.click(screen.getByRole('button', { name: 'اللغة' }))
    await user.click(screen.getByRole('option', { name: /English/ }))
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
      if (url.startsWith('/api/reservations/?')) return response(page([{
        ...booking, statut: 'a_replanifier', actions_autorisees: ['replanifier'],
        huilerie_longitude: 10.76, huilerie_latitude: 34.74,
      }]))
      if (url === '/api/reservations/5/alternatives/') return response({ id: 20, proposition: proposal })
      if (url === '/api/huileries/recommandations/') return response({
        recommandations: [{
          rang: 1,
          huilerie: {
            id: 2, nom: 'Huilerie proche', adresse: 'Adresse', gouvernorat: 'Sfax',
            telephone: '', statut: 'active', longitude: 10.8, latitude: 34.7, distance_km: 4.2,
            capacite_totale_kg_h: 1200, nombre_lignes_actives: 1,
          },
          ligne_id: 9, nom_ligne: 'Ligne A', capacite_kg_h: 1200, tampon_minutes: 15,
          debut_prevu: '2027-01-15T10:00:00Z', fin_prevue: '2027-01-15T11:30:00Z',
          duree_minutes: 90, attente_minutes: 0, motif_code: 'requested_time',
          motif: 'Créneau compatible.',
          explication_ia: 'La plus proche de votre destination après la panne.',
        }],
        suggestions: [], classement: 'distance_attente_duree_capacite',
        verifie_le: '2027-01-01T00:00:00Z',
        resume_ia: 'Une huilerie proche reste disponible après la panne.',
      })
      if (url === '/api/huileries/1/') return response({ ...mill, statut: 'active', distance_km: null, capacite_totale_kg_h: 1000, nombre_lignes_actives: 1 })
      return undefined
    })
    show('/reservations')
    await user.click(await screen.findByRole('button', { name: 'Gérer' }))
    expect(await screen.findByRole('heading', { name: 'Huilerie de secours proche' })).toBeVisible()
    expect(await screen.findByText('Huilerie proche')).toBeVisible()
    expect(screen.getByText(/La plus proche de votre destination après la panne/)).toBeVisible()
    await waitFor(() => expect(fetcher.mock.calls.some(([url]) => url === '/api/huileries/recommandations/')).toBe(true))
    const recoBody = JSON.parse(String(fetcher.mock.calls.find(([url]) => url === '/api/huileries/recommandations/')?.[1]?.body))
    expect(recoBody).toMatchObject({ contexte: 'panne', huilerie_initiale_id: booking.huilerie_id })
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

  it('n’affiche plus le suivi des durées ni les prédictions sur la supervision', async () => {
    const fetcher = mockApi({ ...owner, role: 'admin', is_administrator: true })
    show('/administration')
    expect(await screen.findByRole('heading', { name: 'Supervision administrateur' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Estimation des durées' })).not.toBeInTheDocument()
    expect(screen.queryByText('Créneaux : formule de référence active.')).not.toBeInTheDocument()
    expect(fetcher.mock.calls.some(([url]) => url.includes('/predictions/'))).toBe(false)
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
    await user.click(await screen.findByRole('link', { name: 'Voir la fiche' }))
    expect(await screen.findByRole('heading', { name: mill.nom, level: 1 })).toBeVisible()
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
