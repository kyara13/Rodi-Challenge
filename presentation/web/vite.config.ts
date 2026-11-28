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
      // Sin service worker: dentro de la app Android guardaba en caché la versión vieja
      // y no se veían los cambios al reinstalar. El manifest (icono, nombre) se mantiene.
      injectRegister: null,
      manifest: {
        name: 'Rodi Vision',
        short_name: 'Rodi Vision',
        theme_color: '#36373B',
        background_color: '#FFFFFF',
        display: 'standalone',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
      },
    }),
  ],
  // host: true → accesible desde el móvil en la misma red (http://IP-del-portátil:5173)
  server: { host: true },
})
