import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import fr from './locales/fr.json'
import es from './locales/es.json'
import ca from './locales/ca.json'
import pt from './locales/pt.json'
import en from './locales/en.json'

export const LANGUAGES = [
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
  { code: 'ca', label: 'Català' },
  { code: 'pt', label: 'Português' },
  { code: 'en', label: 'English' },
] as const

i18n.use(initReactI18next).init({
  resources: { fr: { translation: fr }, es: { translation: es }, ca: { translation: ca }, pt: { translation: pt }, en: { translation: en } },
  lng: localStorage.getItem('lang') ?? 'es',
  fallbackLng: 'es',
  interpolation: { escapeValue: false },
})

export default i18n
