import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    // Host et Origin restent cohérents pour la validation CSRF Django.
    // Délimiter les segments : /admin ne doit pas capturer la route React /administration.
    proxy: Object.fromEntries(['/api', '/admin', '/static', '/media'].map(path => [`^${path}(?:/|$)`, {
      target: loadEnv(mode, '.', 'ZITOUNET_').ZITOUNET_API_TARGET ?? 'http://127.0.0.1:8000', changeOrigin: false,
    }])),
  },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'], css: true },
}))
