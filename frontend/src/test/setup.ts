import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
Object.defineProperty(window, 'scrollTo', { configurable: true, value: () => {} })

// Leaflet vérifie la présence du moteur SVG ; jsdom ne fournit pas cette méthode.
Object.defineProperty(SVGSVGElement.prototype, 'createSVGRect', { configurable: true, value: () => ({}) })
Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true,
  value: function (this: HTMLDialogElement) { this.setAttribute('open', '') } })
Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true,
  value: function (this: HTMLDialogElement) { this.removeAttribute('open') } })

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
