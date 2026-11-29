import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'
import './i18n'
import App from './App'
import { applyAppearance } from './lib/appearance'

applyAppearance()

// Quitar el service worker que dejaron las versiones anteriores (servía la app vieja desde la caché)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    if (regs.length) {
      Promise.all(regs.map((r) => r.unregister())).then(() => window.location.reload())
    }
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
