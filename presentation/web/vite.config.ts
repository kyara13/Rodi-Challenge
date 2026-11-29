import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // App instalable en el móvil ("Añadir a pantalla de inicio")
    VitePWA({
      registerType: 'autoUpdate',
      // Sin service worker auto-registrado (main.tsx desregistra SW antiguos para evitar caché obsoleta),
      // pero si se sirve/registra SW nunca intercepta rutas del backend ni /media.
      injectRegister: null,
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        navigateFallbackDenylist: [
          /^\/analyze/,
          /^\/inspections/,
          /^\/vehicles/,
          /^\/media/,
          /^\/health/,
          /^\/docs/,
          /^\/openapi\.json/,
        ],
      },
      manifest: {
        name: 'Rodi Vision',
        short_name: 'Rodi Vision',
        theme_color: '#36373B',
        background_color: '#FFFFFF',
        display: 'standalone',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
    }),
  ],
  // host: true → accesible desde el móvil en la misma red; proxy → mismo origen en desarrollo (:5173 → :8000)
  server: {
    host: true,
    proxy: {
      '/analyze': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/inspections': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/vehicles': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/media': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/health': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
})
