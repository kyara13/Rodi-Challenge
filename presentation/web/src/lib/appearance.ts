import { getSettings } from './settings'

/** Aplica el tema (claro/oscuro) y el tamaño de texto elegidos en Ajustes. */
export function applyAppearance() {
  const s = getSettings()
  const root = document.documentElement
  const dark = s.theme === 'dark' || (s.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  root.classList.toggle('dark', dark)
  root.dataset.textSize = s.textSize
}
