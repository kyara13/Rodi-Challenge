/** Ajustes del móvil (se guardan en el propio teléfono). */
export interface Settings {
  apiUrl: string // dirección del backend; vacío = la de .env.local (VITE_API_URL)
  receptionEmail: string // vacío = RECEPTION_EMAIL del .env del backend
  includePrices: boolean
  includePhotos: boolean
  includeWhatsapp: boolean
  allowAiDepth: boolean // si no se ve la moneda, ¿aceptar la estimación de la IA? (no es una medida)
  voice: boolean // la app dice en voz alta cada paso y cada medida (manos sucias, sin mirar la pantalla)
}

const KEY = 'rodi-settings'

export const DEFAULT_SETTINGS: Settings = {
  apiUrl: '',
  receptionEmail: '',
  includePrices: true,
  includePhotos: true,
  includeWhatsapp: true,
  allowAiDepth: false,
  voice: true,
}

export function getSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}
