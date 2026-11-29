import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Loader2, Smartphone, XCircle } from 'lucide-react'
import { api, apiUrl, DEFAULT_API_URL } from '../api/client'
import { LANGUAGES } from '../i18n'
import { getSettings, saveSettings, type Settings as S } from '../lib/settings'
import { stopVoice } from '../lib/voice'
import { useScan } from '../store/scan'

const field = 'h-12 w-full rounded-xl border-[1.5px] border-[#C9CACD] bg-white px-3 text-base text-rodi-dark outline-none focus:border-rodi-dark'

function Toggle({ label, help, checked, onChange }: { label: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 border-b border-[#EDEDEA] py-3 last:border-0">
      <span className="flex flex-col">
        <span className="font-semibold">{label}</span>
        {help && <span className="text-[13px] text-[#5E5F63]">{help}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-6 w-6 shrink-0 accent-rodi-dark" />
    </label>
  )
}

/** Ajustes: idioma de la app, mecánico, servidor y qué lleva el reporte que recibe recepción. */
export default function Settings() {
  const { t, i18n } = useTranslation()
  const { draft, update } = useScan()
  const [s, setS] = useState<S>(getSettings)
  const [check, setCheck] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle')
  const [checkText, setCheckText] = useState('')

  const set = (patch: Partial<S>) => setS(saveSettings(patch))

  async function testServer() {
    setCheck('busy')
    try {
      const h = await api.health()
      const geminiReady = Boolean(h.gemini_ready ?? h.gemini_key_loaded)
      setCheck('ok')
      setCheckText(geminiReady ? t('settings.serverOk') : t('settings.serverNoKey'))
    } catch (e) {
      setCheck('fail')
      setCheckText((e as Error).message)
    }
  }

  const originFallback = typeof window !== 'undefined' ? window.location.origin : ''
  const effectiveServerUrl = apiUrl() || originFallback
  const serverPlaceholder = DEFAULT_API_URL || originFallback

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('settings.title')}</h1>

      <div className="flex items-start gap-3 rounded-2xl border border-[#E2E4E8] bg-white px-4 py-3 text-[13px] leading-snug text-rodi-dark">
        <Smartphone size={18} className="mt-0.5 shrink-0 text-rodi-dark" aria-hidden="true" />
        <p>
          En iPhone (Safari): pulsa <strong>Compartir → Añadir a pantalla de inicio</strong> para usar Rodi Vision a pantalla completa como app nativa.
        </p>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('settings.app')}</h2>
        <div role="group" aria-label={t('settings.language')} className="grid grid-cols-5 gap-1 rounded-xl bg-[#E8EAED] p-1">
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              aria-pressed={i18n.language === l.code}
              aria-label={l.label}
              onClick={() => {
                i18n.changeLanguage(l.code)
                localStorage.setItem('lang', l.code)
              }}
              className={`h-11 rounded-lg text-sm font-bold ${i18n.language === l.code ? 'bg-rodi-dark text-white' : 'text-rodi-dark'}`}
            >
              {l.code.toUpperCase()}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          {t('scan.mechanic')}
          <input
            className={field}
            value={draft.mechanic}
            onChange={(e) => {
              update({ mechanic: e.target.value })
              localStorage.setItem('mechanic', e.target.value)
            }}
          />
        </label>
      </div>

      <div className="flex flex-col gap-1 rounded-2xl bg-white px-4 pt-4 pb-1">
        <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('settings.report')}</h2>
        <label className="flex flex-col gap-1.5 pt-2 pb-3 text-sm font-bold">
          {t('settings.receptionEmail')}
          <input
            className={field}
            type="email"
            inputMode="email"
            placeholder={t('settings.receptionEmailPlaceholder')}
            value={s.receptionEmail}
            onChange={(e) => set({ receptionEmail: e.target.value })}
          />
        </label>
        <Toggle label={t('settings.includePrices')} checked={s.includePrices} onChange={(v) => set({ includePrices: v })} />
        <Toggle label={t('settings.includePhotos')} checked={s.includePhotos} onChange={(v) => set({ includePhotos: v })} />
        <Toggle label={t('settings.includeWhatsapp')} help={t('settings.includeWhatsappHelp')} checked={s.includeWhatsapp} onChange={(v) => set({ includeWhatsapp: v })} />
      </div>

      <div className="flex flex-col gap-1 rounded-2xl bg-white px-4 pt-4 pb-1">
        <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('settings.measure')}</h2>
        <Toggle label={t('settings.allowAi')} help={t('settings.allowAiHelp')} checked={s.allowAiDepth} onChange={(v) => set({ allowAiDepth: v })} />
        <Toggle
          label={t('settings.voice')}
          help={t('settings.voiceHelp')}
          checked={s.voice}
          onChange={(v) => {
            if (!v) stopVoice()
            set({ voice: v })
          }}
        />
      </div>

      <div className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('settings.server')}</h2>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          {t('settings.serverUrl')}
          <input className={field} inputMode="url" placeholder={serverPlaceholder} value={s.apiUrl} onChange={(e) => set({ apiUrl: e.target.value })} />
        </label>
        <p className="text-[13px] text-[#5E5F63]">
          {t('settings.serverUsed')}: <strong className="font-mono">{effectiveServerUrl}</strong>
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
          <p className={`flex items-start gap-2 rounded-xl p-3 text-sm font-semibold ${check === 'ok' ? 'bg-[#E3F4EA] text-[#1B6B3A]' : 'bg-[#FDE2E2] text-[#A11D1D]'}`}>
            {check === 'ok' ? <CheckCircle2 size={18} className="shrink-0" /> : <XCircle size={18} className="shrink-0" />}
            {checkText}
          </p>
        )}
      </div>
    </section>
  )
}
