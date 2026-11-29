import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Check, CheckCircle2, ChevronDown, Info, Loader2, LogOut, Mail, Palette, Languages, Wrench, X, XCircle } from 'lucide-react'
import { api, apiUrl, DEFAULT_API_URL } from '../api/client'
import { LANGUAGES } from '../i18n'
import { applyAppearance } from '../lib/appearance'
import { clearProfile, fullName, getProfile, initials, resizePhoto, saveProfile, type Profile } from '../lib/profile'
import { getSettings, saveSettings, type Settings as S } from '../lib/settings'
import { useScan } from '../store/scan'

const APP_VERSION = '1.0.0'
const DEV_TAPS = 7

const field = 'h-12 w-full rounded-xl border-[1.5px] border-[#C9CACD] bg-white px-3 text-base text-rodi-dark outline-none focus:border-rodi-dark'

function Card({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl bg-white px-4 pt-4 pb-2">
      <h2 className="flex items-center gap-2 pb-1 text-sm font-bold tracking-wide text-[#5E5F63] uppercase">
        {icon}
        {title}
      </h2>
      {children}
    </div>
  )
}

function Toggle({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 border-b border-[#EDEDEA] py-3 text-left last:border-0"
    >
      <span className="flex flex-col">
        <span className="font-semibold">{label}</span>
        {help && <span className="text-[13px] text-[#5E5F63]">{help}</span>}
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-rodi-yellow' : 'bg-[#C9CACD]'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; text: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-2 border-b border-[#EDEDEA] py-3 last:border-0">
      <span className="font-semibold">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-xl bg-[#E8EAED] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={value === o.v}
            onClick={() => onChange(o.v)}
            className={`h-10 rounded-lg text-sm font-bold ${value === o.v ? 'bg-rodi-yellow text-rodi-dark shadow-sm' : 'text-rodi-dark'}`}
          >
            {o.text}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Ajustes: perfil del mecánico, idioma y accesibilidad, apariencia, envío de informes y ayuda. */
export default function Settings() {
  const { t, i18n } = useTranslation()
  const { update } = useScan()
  const [s, setS] = useState<S>(getSettings)
  const [p, setP] = useState<Profile>(getProfile)
  const [howToOpen, setHowToOpen] = useState(false)
  const [taps, setTaps] = useState(0)
  const [dev, setDev] = useState(() => localStorage.getItem('rodi-dev') === '1')
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [loggedOut, setLoggedOut] = useState(false)
  const [check, setCheck] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle')
  const [checkText, setCheckText] = useState('')
  const photoInput = useRef<HTMLInputElement>(null)

  const set = (patch: Partial<S>) => {
    setS(saveSettings(patch))
    applyAppearance()
  }

  const setProfile = (patch: Partial<Profile>) => {
    const next = saveProfile(patch)
    setP(next)
    update({ mechanic: fullName(next) })
    setLoggedOut(false)
  }

  async function onPhoto(file: File | undefined) {
    if (file) {
      try {
        setProfile({ photo: await resizePhoto(file) })
      } catch {
        /* imagen no válida: se deja la que había */
      }
    }
  }

  function logout() {
    clearProfile()
    setP(getProfile())
    update({ mechanic: '' })
    setConfirmLogout(false)
    setLoggedOut(true)
    window.scrollTo({ top: 0 })
  }

  function tapVersion() {
    const n = taps + 1
    setTaps(n)
    if (n >= DEV_TAPS) {
      setDev(true)
      localStorage.setItem('rodi-dev', '1')
      setTaps(0)
    }
  }

  function hideDev() {
    setDev(false)
    localStorage.removeItem('rodi-dev')
  }

  async function testServer() {
    setCheck('busy')
    try {
      const h = await api.health()
      setCheck('ok')
      setCheckText(h.gemini_key_loaded ? t('settings.serverOk') : t('settings.serverNoKey'))
    } catch (e) {
      setCheck('fail')
      setCheckText((e as Error).message)
    }
  }

  const name = fullName(p)

  return (
    <section className="flex flex-col gap-4 pb-4">
      <h1 className="text-2xl font-extrabold">{t('settings.title')}</h1>

      {loggedOut && (
        <p className="flex items-center gap-2 rounded-xl bg-[#E3F4EA] p-3 text-sm font-semibold text-[#1B6B3A]">
          <CheckCircle2 size={18} className="shrink-0" />
          {t('settings.loggedOut')}
        </p>
      )}

      {/* Perfil */}
      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            aria-label={p.photo ? t('settings.changePhoto') : t('settings.addPhoto')}
            className="relative h-20 w-20 shrink-0"
          >
            {p.photo ? (
              <img src={p.photo} alt="" className="h-20 w-20 rounded-full object-cover" />
            ) : (
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-rodi-yellow text-2xl font-extrabold text-rodi-dark">
                {initials(p) || <Camera size={28} />}
              </span>
            )}
            <span className="absolute right-0 bottom-0 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-rodi-dark text-white">
              <Camera size={14} />
            </span>
          </button>
          <input ref={photoInput} type="file" accept="image/*" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xl font-extrabold">{name || t('settings.noName')}</span>
            <span className="truncate text-sm text-[#5E5F63]">{p.workshop || t('settings.mechanicRole')}</span>
            {p.photo && (
              <button type="button" onClick={() => setProfile({ photo: '' })} className="mt-1 self-start text-[13px] font-bold underline">
                {t('settings.removePhoto')}
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            {t('settings.firstName')}
            <input className={field} autoComplete="given-name" value={p.firstName} onChange={(e) => setProfile({ firstName: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            {t('settings.lastName')}
            <input className={field} autoComplete="family-name" value={p.lastName} onChange={(e) => setProfile({ lastName: e.target.value })} />
          </label>
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          {t('settings.workshop')}
          <input className={field} placeholder={t('settings.workshopPlaceholder')} value={p.workshop} onChange={(e) => setProfile({ workshop: e.target.value })} />
        </label>
      </div>

      {/* Idioma y accesibilidad */}
      <Card icon={<Languages size={16} />} title={t('settings.langAccess')}>
        <div role="radiogroup" aria-label={t('settings.language')} className="flex flex-col border-b border-[#EDEDEA] pb-2">
          {LANGUAGES.map((l) => {
            const on = i18n.language === l.code
            return (
              <button
                key={l.code}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => {
                  i18n.changeLanguage(l.code)
                  localStorage.setItem('lang', l.code)
                }}
                className="flex h-11 items-center justify-between rounded-lg px-1 text-left"
              >
                <span className={on ? 'font-bold' : ''}>{l.label}</span>
                {on && <Check size={20} className="text-rodi-dark" />}
              </button>
            )
          })}
        </div>
        <Toggle label={t('settings.voice')} help={t('settings.voiceHelp')} checked={s.voice} onChange={(v) => set({ voice: v })} />
        <Toggle label={t('settings.voiceCommands')} help={t('settings.voiceCommandsHelp')} checked={s.voiceCommands} onChange={(v) => set({ voiceCommands: v })} />
        <Segmented
          label={t('settings.textSize')}
          value={s.textSize}
          onChange={(v) => set({ textSize: v })}
          options={[
            { v: 'normal', text: t('settings.textNormal') },
            { v: 'large', text: t('settings.textLarge') },
            { v: 'xlarge', text: t('settings.textXLarge') },
          ]}
        />
      </Card>

      {/* Apariencia */}
      <Card icon={<Palette size={16} />} title={t('settings.appearance')}>
        <Segmented
          label={t('settings.theme')}
          value={s.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { v: 'light', text: t('settings.themeLight') },
            { v: 'dark', text: t('settings.themeDark') },
            { v: 'system', text: t('settings.themeSystem') },
          ]}
        />
      </Card>

      {/* Envío de informes */}
      <Card icon={<Mail size={16} />} title={t('settings.report')}>
        <label className="flex flex-col gap-1.5 pb-3 text-sm font-bold">
          {t('settings.receptionEmail')}
          <input
            className={field}
            type="email"
            inputMode="email"
            placeholder={t('settings.receptionEmailPlaceholder')}
            value={s.receptionEmail}
            onChange={(e) => set({ receptionEmail: e.target.value })}
          />
          <span className="text-[13px] font-normal text-[#5E5F63]">{t('settings.receptionEmailHelp')}</span>
        </label>
        <Toggle label={t('settings.includePrices')} checked={s.includePrices} onChange={(v) => set({ includePrices: v })} />
        <Toggle label={t('settings.includePhotos')} checked={s.includePhotos} onChange={(v) => set({ includePhotos: v })} />
        <Toggle label={t('settings.includeWhatsapp')} help={t('settings.includeWhatsappHelp')} checked={s.includeWhatsapp} onChange={(v) => set({ includeWhatsapp: v })} />
      </Card>

      {/* Acerca de y ayuda */}
      <Card icon={<Info size={16} />} title={t('settings.about')}>
        <button type="button" aria-expanded={howToOpen} onClick={() => setHowToOpen(!howToOpen)} className="flex w-full items-center justify-between border-b border-[#EDEDEA] py-3 text-left font-semibold">
          {t('settings.howTo')}
          <ChevronDown size={20} className={`transition-transform ${howToOpen ? 'rotate-180' : ''}`} />
        </button>
        {howToOpen && (
          <ol className="flex flex-col gap-2 border-b border-[#EDEDEA] py-3">
            {[1, 2, 3, 4].map((n) => (
              <li key={n} className="flex gap-3 text-sm">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rodi-yellow text-xs font-extrabold text-rodi-dark">{n}</span>
                {t(`settings.howTo${n}`)}
              </li>
            ))}
          </ol>
        )}
        <button type="button" onClick={tapVersion} className="flex w-full items-center justify-between border-b border-[#EDEDEA] py-3 text-left">
          <span className="font-semibold">{t('settings.version')}</span>
          <span className="text-[#5E5F63]">{APP_VERSION}</span>
        </button>
        <p className="py-3 text-[13px] text-[#5E5F63]">{t('settings.madeFor')}</p>
      </Card>

      {/* Opciones de desarrollador: ocultas (7 toques en "Versión"), para preparar la demo */}
      {dev && (
        <Card icon={<Wrench size={16} />} title={t('settings.dev')}>
          <label className="flex flex-col gap-1.5 pt-1 text-sm font-bold">
            {t('settings.serverUrl')}
            <input className={field} inputMode="url" placeholder={DEFAULT_API_URL} value={s.apiUrl} onChange={(e) => set({ apiUrl: e.target.value })} />
          </label>
          <p className="py-2 text-[13px] text-[#5E5F63]">
            {t('settings.serverUsed')}: <strong className="font-mono">{apiUrl()}</strong>
            {s.apiUrl && (
              <button type="button" onClick={() => set({ apiUrl: '' })} className="ml-2 font-bold underline">
                {t('settings.serverReset')}
              </button>
            )}
          </p>
          <button type="button" onClick={testServer} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-rodi-dark font-bold">
            {check === 'busy' && <Loader2 size={18} className="animate-spin" />}
            {t('settings.testServer')}
          </button>
          {(check === 'ok' || check === 'fail') && (
            <p className={`mt-2 flex items-start gap-2 rounded-xl p-3 text-sm font-semibold ${check === 'ok' ? 'bg-[#E3F4EA] text-[#1B6B3A]' : 'bg-[#FDE2E2] text-[#A11D1D]'}`}>
              {check === 'ok' ? <CheckCircle2 size={18} className="shrink-0" /> : <XCircle size={18} className="shrink-0" />}
              {checkText}
            </p>
          )}
          <button type="button" onClick={hideDev} className="flex items-center gap-1 self-start py-3 text-sm font-bold underline">
            <X size={14} /> {t('settings.devHide')}
          </button>
        </Card>
      )}

      {/* Cerrar sesión */}
      {confirmLogout ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-white p-4">
          <p className="font-semibold">{t('settings.logoutConfirm')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setConfirmLogout(false)} className="h-12 rounded-xl border-[1.5px] border-rodi-dark font-bold">
              {t('settings.cancel')}
            </button>
            <button type="button" onClick={logout} className="h-12 rounded-xl bg-[#A11D1D] font-bold text-white">
              {t('settings.logoutYes')}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirmLogout(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#A11D1D] bg-white font-bold text-[#A11D1D]">
          <LogOut size={18} /> {t('settings.logout')}
        </button>
      )}
    </section>
  )
}
