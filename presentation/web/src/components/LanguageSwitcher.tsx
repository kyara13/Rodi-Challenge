import { useTranslation } from 'react-i18next'
import { LANGUAGES } from '../i18n'

export default function LanguageSwitcher() {
  const { i18n } = useTranslation()
  return (
    <select
      className="rounded bg-white/10 px-2 py-1 text-sm"
      value={i18n.language}
      onChange={(e) => {
        i18n.changeLanguage(e.target.value)
        localStorage.setItem('lang', e.target.value)
      }}
    >
      {LANGUAGES.map((l) => (
        <option key={l.code} value={l.code} className="text-black">
          {l.code.toUpperCase()}
        </option>
      ))}
    </select>
  )
}
