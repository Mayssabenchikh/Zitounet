import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import i18n from './i18n'

const response = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data })
function mockApi(status = 200) {
  const fetcher = vi.fn(async (url: string, _options?: RequestInit) => {
    if (url === '/api/auth/session/') return response({ user: null, csrfToken: 'reset-csrf' })
    if (status !== 200) return response({ errors: [{ code: 'invalid_reset_link', message: 'Lien expiré ou service indisponible.' }] }, status)
    return response({ message: 'Réponse générique.', delivery: 'email' })
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
function LocationProbe() { const location = useLocation(); return <span data-testid="location">{location.pathname + location.search + location.hash}</span> }
function show(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><App /><LocationProbe /></MemoryRouter></QueryClientProvider>)
  return client
}
function fillPasswords(password = 'New-password-831!', confirmation = password) {
  fireEvent.change(screen.getByLabelText('Nouveau mot de passe', { selector: 'input' }), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('Confirmer le mot de passe'), { target: { value: confirmation } })
}
const resetLink = '/reinitialiser-mot-de-passe#uid=MTI&token=temporary-token&lang=fr'
beforeEach(async () => { localStorage.clear(); sessionStorage.clear(); await i18n.changeLanguage('fr') })

describe('Récupération du mot de passe par email', () => {
  it('ouvre le formulaire depuis Login et transmet seulement l’email avec CSRF', async () => {
    const fetcher = mockApi(); show('/connexion')
    await userEvent.click(await screen.findByRole('link', { name: 'Mot de passe oublié ?' }))
    const form = await screen.findByRole('form', { name: 'Mot de passe oublié ?' })
    fireEvent.change(within(form).getByLabelText('Adresse email'), { target: { value: 'farmer@example.test' } })
    await userEvent.click(within(form).getByRole('button', { name: 'Envoyer le lien' }))
    expect(await screen.findByRole('status')).toHaveTextContent(i18n.t('portal:resetSent'))
    const options = fetcher.mock.calls.find(([url]) => url === '/api/auth/mot-de-passe-oublie/')![1]!
    expect(JSON.parse(options.body as string)).toEqual({ email: 'farmer@example.test' })
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'reset-csrf', 'Accept-Language': 'fr' })
    expect(options.credentials).toBe('same-origin')
    expect(screen.queryByText(i18n.t('portal:resetConsole'))).not.toBeInTheDocument()
    expect(Object.keys(localStorage)).toEqual(['zitounet.language'])
  })
  it('conserve un échec de demande sans annoncer un email envoyé', async () => {
    mockApi(500); show('/mot-de-passe-oublie')
    fireEvent.change(await screen.findByLabelText('Adresse email'), { target: { value: 'farmer@example.test' } })
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Lien expiré ou service indisponible.')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Adresse email')).toHaveValue('farmer@example.test')
  })
  it('efface le fragment de l’URL et envoie le jeton uniquement dans le POST', async () => {
    const fetcher = mockApi(); const client = show(resetLink)
    await screen.findByLabelText('Nouveau mot de passe', { selector: 'input' })
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/reinitialiser-mot-de-passe'))
    fillPasswords()
    await userEvent.click(screen.getByRole('button', { name: i18n.t('portal:resetSubmit') }))
    expect(await screen.findByRole('status')).toHaveTextContent(i18n.t('portal:resetDone'))
    const options = fetcher.mock.calls.find(([url]) => url === '/api/auth/reinitialiser-mot-de-passe/')![1]!
    expect(JSON.parse(options.body as string)).toEqual({ uid: 'MTI', token: 'temporary-token', new_password: 'New-password-831!', confirmation: 'New-password-831!' })
    expect(options.headers).toMatchObject({ 'X-CSRFToken': 'reset-csrf' })
    expect(fetcher.mock.calls.every(([url]) => !url.includes('temporary-token'))).toBe(true)
    expect(screen.queryByLabelText('Nouveau mot de passe')).not.toBeInTheDocument()
    expect(client.getQueryData(['session'])).toMatchObject({ user: null })
    expect(Object.keys(localStorage)).toEqual(['zitounet.language'])
    expect(sessionStorage.length).toBe(0)
    await userEvent.click(screen.getByRole('link', { name: 'Retour à la connexion' }))
    expect(await screen.findByRole('form', { name: 'Se connecter' })).toBeVisible()
  })
  it('refuse une confirmation différente avant tout POST', async () => {
    const fetcher = mockApi(); show(resetLink)
    await screen.findByLabelText('Nouveau mot de passe', { selector: 'input' }); fillPasswords('New-password-831!', 'Different-831!')
    await userEvent.click(screen.getByRole('button', { name: i18n.t('portal:resetSubmit') }))
    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('portal:passwordMismatch'))
    expect(fetcher.mock.calls.some(([url]) => url === '/api/auth/reinitialiser-mot-de-passe/')).toBe(false)
  })
  it('propose un nouveau lien si le jeton a expiré et efface les mots de passe', async () => {
    mockApi(400); show(resetLink)
    await screen.findByLabelText('Nouveau mot de passe', { selector: 'input' }); fillPasswords()
    await userEvent.click(screen.getByRole('button', { name: i18n.t('portal:resetSubmit') }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Lien expiré ou service indisponible.')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Nouveau mot de passe', { selector: 'input' })).toHaveValue('')
    expect(screen.getByLabelText('Confirmer le mot de passe')).toHaveValue('')
    expect(screen.getByRole('link', { name: i18n.t('portal:resetNewLink') })).toHaveAttribute('href', '/mot-de-passe-oublie')
  })
  it('refuse un lien incomplet sans formulaire ni appel de confirmation', async () => {
    const fetcher = mockApi(); show('/reinitialiser-mot-de-passe#uid=MTI')
    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('portal:resetInvalid'))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(fetcher.mock.calls.some(([url]) => url === '/api/auth/reinitialiser-mot-de-passe/')).toBe(false)
  })
  it('applique la langue arabe du lien et conserve la saisie en changeant de langue', async () => {
    mockApi(); show(resetLink.replace('lang=fr', 'lang=ar'))
    await waitFor(() => expect(document.documentElement).toHaveAttribute('dir', 'rtl'))
    fireEvent.change(document.querySelector('#reset-password')!, { target: { value: 'New-password-831!' } })
    await userEvent.click(screen.getByRole('button', { name: 'اللغة' }))
    await userEvent.click(screen.getByRole('option', { name: /English/ }))
    expect(document.documentElement).toHaveAttribute('dir', 'ltr')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(i18n.t('portal:resetTitle'))
    expect(document.querySelector('#reset-password')).toHaveValue('New-password-831!')
  })
})
