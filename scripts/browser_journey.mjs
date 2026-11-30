// Pilote Chrome par son protocole natif : aucune dépendance E2E ni connexion à une base ici.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

let input = ''
for await (const chunk of process.stdin) input += chunk
const config = JSON.parse(input)
const profile = await mkdtemp(join(tmpdir(), 'zitounet-browser-test-'))
const chrome = spawn(config.chrome, [
  '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-extensions', '--remote-debugging-pipe',
  `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] })
let browserLog = ''
chrome.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-2000) })
let nextId = 0
let buffer = ''
const pending = new Map()
const pages = new Map()
const runtimeErrors = []
const closed = new Promise(resolve => chrome.once('exit', resolve))
function rejectPending(error) {
  for (const { reject, timeout } of pending.values()) { clearTimeout(timeout); reject(error) }
  pending.clear()
}
chrome.on('error', rejectPending)
chrome.on('exit', () => rejectPending(new Error('Chrome a quitté le test.')))
chrome.stdio[4].setEncoding('utf8')
chrome.stdio[4].on('data', chunk => {
  buffer += chunk.toString()
  let end
  while ((end = buffer.indexOf('\0')) >= 0) {
    const raw = buffer.slice(0, end); buffer = buffer.slice(end + 1)
    if (!raw) continue
    const message = JSON.parse(raw)
    if (message.id) {
      const task = pending.get(message.id)
      if (!task) continue
      clearTimeout(task.timeout); pending.delete(message.id)
      if (message.error) task.reject(new Error(message.error.message))
      else task.resolve(message.result)
    } else {
      if (message.method === 'Runtime.exceptionThrown') runtimeErrors.push(message.params.exceptionDetails.text)
      const page = pages.get(message.sessionId)
      if (page && message.method === 'Network.requestWillBeSent') {
        const { request } = message.params
        if (request.method === 'POST' && request.url === config.origin + '/api/reservations/') page.bookingWrites++
      }
      if (page && message.method === 'Network.responseReceived') {
        const { response } = message.params
        if (response.url === config.origin + '/api/reservations/') page.bookingStatuses.push(response.status)
      }
    }
  }
})
function command(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++nextId
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`Délai CDP dépassé : ${method}`)) }, 10000)
    pending.set(id, { resolve, reject, timeout })
    chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0')
  })
}
const literal = value => JSON.stringify(value)
class Page {
  bookingWrites = 0
  bookingStatuses = []
  constructor(session) { this.session = session; pages.set(session, this) }
  send(method, params) { return command(method, params, this.session) }
  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
    return result.result.value
  }
  async wait(expression, label) {
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) {
      if (await this.evaluate(`Boolean(${expression})`)) return
      await sleep(50)
    }
    throw new Error(`Attente dépassée : ${label}`)
  }
  element(selector, text) {
    return `[...document.querySelectorAll(${literal(selector)})].find(el => el.getBoundingClientRect().width > 0 && !el.disabled${text ? ` && (() => { const clone = el.cloneNode(true); clone.querySelectorAll('[aria-hidden="true"]').forEach(node => node.remove()); return clone.textContent.trim() === ${literal(text)} })()` : ''})`
  }
  async click(selector, text) {
    const element = this.element(selector, text)
    await this.wait(element, `contrôle ${text || selector}`)
    const point = await this.evaluate(`(() => { const el = ${element}; el.scrollIntoView({block:'center',behavior:'instant'}); const r = el.getBoundingClientRect(); return { x:r.x+r.width/2, y:r.y+r.height/2 } })()`)
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  }
  async value(selector, value) {
    await this.wait(`document.querySelector(${literal(selector)})`, selector)
    await this.evaluate(`(() => {
      const el = document.querySelector(${literal(selector)});
      const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,'value').set.call(el, ${literal(value)});
      el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));
    })()`)
  }
  async goto(path) {
    await this.send('Page.navigate', { url: config.origin + path })
    await this.wait(`document.querySelector('main') && (location.pathname === ${literal(path.split('?')[0])} || (location.pathname === '/connexion' && document.querySelector('.auth-page form')))`, path)
  }
  async login(username) {
    await this.goto('/connexion')
    await this.value('#auth-username', username)
    await this.value('#auth-password', config.password)
    await this.click('.auth-page form button', 'Se connecter')
    await this.wait(`document.querySelector('.dashboard-layout') && document.querySelector('.account-nav a[href="/profil"]')`, 'connexion')
    const role = username === config.owner ? 'proprietaire' : username === config.agent ? 'agent' : username === config.admin ? 'admin' : 'agriculteur'
    assert.equal(await this.evaluate('location.pathname'), `/app/${role}`)
    await this.goto(`/app/${role}`)
    await this.wait(`document.querySelector('.dashboard-layout')`, 'rafraîchissement du dashboard privé')
  }
  async prepareSlot() {
    await this.goto('/huileries')
    await this.click('.mill-card button', 'Consulter les créneaux')
    await this.value('#slot-start', config.start)
    await this.click('.availability-panel button', 'Vérifier ce créneau')
    await this.wait(this.element('.slot-available button', 'Demander ce créneau'), 'créneau disponible')
  }
}
async function capture(page, name) {
  if (!config.screenshots) return
  if (name.startsWith('dashboard-')) {
    await page.wait(`document.querySelector('.statistics-grid') && !document.querySelector('main [role="status"]')`, 'données du dashboard avant capture')
  }
  await mkdir(config.screenshots, { recursive: true })
  const result = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(join(config.screenshots, name + '.png'), Buffer.from(result.data, 'base64'))
}
async function newPage() {
  const { browserContextId } = await command('Target.createBrowserContext')
  const { targetId } = await command('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true })
  const page = new Page(sessionId)
  await page.send('Page.enable')
  await page.send('Runtime.enable')
  await page.send('Network.enable')
  // La carte conserve ses contrôles réels ; le succès du parcours ne dépend pas d'Internet.
  await page.send('Network.setBlockedURLs', { urls: ['https://tile.openstreetmap.org/*', 'https://*.tile.openstreetmap.org/*'] })
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  return page
}
try {
  await command('Browser.getVersion')
  const farmers = [await newPage(), await newPage()]
  await farmers[0].login(config.farmer)
  await farmers[1].login(config.other)
  await farmers[0].prepareSlot()
  await farmers[1].prepareSlot()
  // Deux interfaces ont vérifié le même créneau avant toute réservation.
  await Promise.all(farmers.map(page => page.click('.slot-available button', 'Demander ce créneau')))
  for (const page of farmers) await page.wait(`document.querySelector('.booking-receipt') || document.querySelector('.availability-panel [role="alert"]')`, 'réponse de réservation')
  const winner = await farmers[0].evaluate(`Boolean(document.querySelector('.booking-receipt'))`) ? 0 : 1
  const accepted = farmers[winner], rejected = farmers[1 - winner]
  assert.deepEqual(accepted.bookingStatuses, [201])
  assert.deepEqual(rejected.bookingStatuses, [409])
  assert.equal(await rejected.evaluate(`Boolean(document.querySelector('.booking-receipt'))`), false)
  await accepted.wait(`document.querySelector('.booking-receipt').textContent.includes('en attente de confirmation')`, 'demande provisoire')
  await rejected.goto('/reservations')
  await rejected.wait(`document.querySelector('main').textContent.includes('Aucune réservation accessible')`, 'confidentialité entre agriculteurs')
  assert.equal(await rejected.evaluate(`document.querySelectorAll('.booking-card').length`), 0)

  const owner = await newPage()
  await owner.login(config.owner)
  await capture(owner, 'dashboard-proprietaire');
  await owner.goto('/reservations')
  await owner.click('.booking-card button', 'Confirmer')
  await owner.wait(`document.querySelector('.status-confirmee')`, 'confirmation propriétaire')
  await accepted.goto('/reservations')
  await accepted.wait(`document.querySelector('.status-confirmee')`, 'confirmation visible agriculteur')
  assert.equal(await accepted.evaluate(`Boolean(${accepted.element('.booking-card button', 'Confirmer')})`), false)
  await accepted.click('.history-panel summary', 'Voir l’historique')
  await accepted.wait(`document.querySelectorAll('.history-panel li').length === 2`, 'historique création et confirmation')
  await accepted.click('.booking-card button', 'Annuler cette réservation')
  await accepted.wait(`document.querySelector('.status-annulee')`, 'annulation agriculteur')
  await owner.goto('/reservations')
  await owner.wait(`document.querySelector('.status-annulee')`, 'annulation visible propriétaire')
  // Gestion propriétaire : création d'une ligne et déclaration d'une panne.
  await owner.goto(`/gestion/${config.millId}?section=lines`)
  await owner.click('main button', 'Ajouter une ligne')
  await owner.value('.resource-form input[id$="-nom"]', '[TEST] Ligne Chrome')
  await owner.click('.resource-form button', 'Enregistrer')
  await owner.wait(`document.querySelector('main').textContent.includes('[TEST] Ligne Chrome') && !document.querySelector('.resource-form')`, 'ligne enregistrée')
  await owner.click('.management-card button', 'Pannes et indisponibilités')
  await owner.click('main button', 'Déclarer une indisponibilité')
  await owner.value('.resource-form textarea', '[TEST] Panne Chrome')
  await owner.click('.resource-form button', 'Enregistrer')
  await owner.wait(`!document.querySelector('.resource-form') && document.querySelector('main').textContent.includes('[TEST] Panne Chrome')`, 'panne enregistrée')

  const agent = await newPage()
  await agent.login(config.agent)
  await capture(agent, 'dashboard-agent')
  await agent.goto('/planning')
  await agent.wait(`document.querySelector('#planning-day')`, 'planning agent')
  await agent.goto('/reservations')
  await agent.click('.booking-card button', 'Démarrer la trituration')
  await agent.wait(`document.querySelector('.status-en_cours')`, 'opération démarrée')
  await agent.click('.booking-card button', 'Terminer la trituration')
  await agent.value('.resource-form input[type="number"]', '490.50')
  await agent.click('.resource-form button', 'Enregistrer')
  await agent.wait(`document.querySelector('.status-terminee')`, 'opération terminée')
  await agent.goto('/operations')
  await agent.wait(`document.querySelector('main').textContent.includes('490,5')`, 'quantité réelle')

  const administrator = await newPage()
  await administrator.login(config.admin)
  await administrator.wait(`document.querySelector('table tbody tr')`, 'annuaire administrateur')
  await capture(administrator, 'dashboard-admin')
  assert.equal(await administrator.evaluate(`Boolean(document.querySelector('a[href="/admin/accounts/user/"]'))`), false)
  await administrator.goto('/gestion')
  await administrator.wait(`document.querySelector('.management-card')`, 'supervision des huileries')

  const registration = await newPage()
  await registration.goto('/inscription')
  await registration.wait(`document.querySelector('#auth-confirmation')`, 'inscription complète')
  await capture(registration, 'inscription-desktop')
  await registration.value('#auth-username', 'browser-new-farmer')
  await registration.value('#auth-email', 'new-browser@example.test')
  await registration.value('#auth-password', config.password)
  await registration.value('#auth-confirmation', config.password)
  await registration.click('.auth-page form button', 'Créer un compte')
  await registration.wait(`location.pathname === '/app/agriculteur' && document.querySelector('.statistics-grid')`, 'inscription et dashboard agriculteur')
  await capture(registration, 'dashboard-agriculteur')
  // Parcours public : fiche, vérification, demande puis suivi individuel.
  const later = new Date(config.start + ':00+01:00')
  later.setTime(later.getTime() + 3 * 60 * 60 * 1000)
  await registration.goto(`/huileries/${config.millId}?${new URLSearchParams({ quantite: '300', debut: later.toISOString() })}`)
  await registration.click('.availability-panel button', 'Vérifier ce créneau')
  await registration.click('.slot-available button', 'Demander ce créneau')
  await registration.wait(`/^\\/reservations\\/\\d+$/.test(location.pathname) && document.querySelector('.status-en_attente')`, 'demande et suivi individuel')
  await registration.click('.booking-card button', 'Annuler cette réservation')
  await registration.wait(`document.querySelector('.status-annulee')`, 'annulation depuis le suivi individuel')
  await registration.goto('/app/agriculteur')
  await registration.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await registration.click('.dashboard-toggle')
  await registration.wait(`document.querySelector('.dashboard-sidebar[data-open="true"]')`, 'menu dashboard mobile')
  await registration.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' })
  await registration.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' })
  await registration.wait(`document.querySelector('.dashboard-sidebar[data-open="false"]')`, 'fermeture du menu par Échap')
  await registration.value('.language-picker select', 'ar')
  await registration.wait(`document.documentElement.dir === 'rtl'`, 'dashboard arabe')
  await capture(registration, 'dashboard-agriculteur-mobile-ar')
  assert.equal(await registration.evaluate('document.documentElement.scrollWidth <= innerWidth'), true)

  await accepted.goto('/administration')
  await accepted.wait(`document.querySelector('main h1')?.textContent === 'Accès non autorisé'`, 'refus espace administrateur')
  await accepted.click('.account-nav button', 'Se déconnecter')
  await accepted.wait(accepted.element('.account-nav a', 'Se connecter'), 'réponse de déconnexion')
  await accepted.goto('/reservations')
  await accepted.wait(`location.pathname === '/connexion' && document.querySelector('.auth-page')`, 'déconnexion')
  assert.equal(await accepted.evaluate(`document.querySelectorAll('.booking-card').length`), 0)
  assert.deepEqual(await accepted.evaluate('Object.keys(localStorage)'), ['zitounet.language'])

  await capture(accepted, 'connexion-desktop')
  await accepted.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await accepted.value('.language-picker select', 'ar')
  await accepted.wait(`document.documentElement.dir === 'rtl'`, 'connexion arabe')
  await capture(accepted, 'connexion-mobile-ar')
  assert.equal(await accepted.evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
  await accepted.value('.language-picker select', 'fr')
  await accepted.goto('/')
  await accepted.click('.menu-toggle')
  for (const [language, direction] of [['ar', 'rtl'], ['en', 'ltr'], ['fr', 'ltr']]) {
    await accepted.value('.language-picker select', language)
    await accepted.wait(`document.documentElement.lang === ${literal(language)} && document.documentElement.dir === ${literal(direction)}`, `langue ${language}`)
    assert.equal(await accepted.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `Débordement horizontal en ${language}`)
    assert.equal(await accepted.evaluate(`Boolean(document.querySelector('.hero-poster')) && !document.querySelector('.hero-video')`), true)
  }
  assert.deepEqual(runtimeErrors, [])
  assert.deepEqual(farmers.map(page => page.bookingWrites), [1, 1])
  console.log(JSON.stringify({ winner, bookingWrites: farmers.map(page => page.bookingWrites), runtimeErrors, languages: ['fr', 'ar', 'en'] }))
} catch (error) {
  console.error(error.stack)
  if (chrome.exitCode !== null) console.error(browserLog)
  process.exitCode = 1
} finally {
  await command('Browser.close').catch(() => {})
  const ended = await Promise.race([closed.then(() => true), sleep(3000).then(() => false)])
  if (!ended) { chrome.kill('SIGKILL'); await closed }
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
