import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { api } from '../../api/client'
import type { Sidewall } from '../../api/types'

type Fields = { width: string; aspect: string; construction: string; rim: string; load: string; speed: string; dot: string; brand: string; model: string }

const fromSpec = (s: Sidewall | null): Fields => ({
  width: s?.width_mm?.toString() ?? '',
  aspect: s?.aspect_ratio?.toString() ?? '',
  construction: s?.construction ?? '',
  rim: s?.rim_inches?.toString() ?? '',
  load: s?.load_index?.toString() ?? '',
  speed: s?.speed_rating ?? '',
  // DOT: últimas 4 cifras = semana (2) + año (2). "3423" = semana 34 de 2023
  dot: s?.dot ? `${String(s.dot.week).padStart(2, '0')}${String(s.dot.year % 100).padStart(2, '0')}` : '',
  brand: s?.brand ?? '',
  model: s?.model ?? '',
})

/**
 * Lo que dice el flanco, casilla por casilla (como en la diapositiva de Rodi).
 * La foto las rellena; el mecánico puede escribirlas o corregirlas a mano.
 * Al cambiar una casilla se recalculan carga en kg, velocidad en km/h y edad (nivel 1, sin IA).
 */
export default function SidewallBoxes({ spec, onChange }: { spec: Sidewall | null; onChange: (s: Sidewall) => void }) {
  const { t } = useTranslation()
  const [f, setF] = useState<Fields>(() => fromSpec(spec))
  const [dotError, setDotError] = useState(false)

  useEffect(() => setF(fromSpec(spec)), [spec])

  async function commit(next: Fields) {
    const dotOk = next.dot === '' || (/^\d{4}$/.test(next.dot) && +next.dot.slice(0, 2) >= 1 && +next.dot.slice(0, 2) <= 53)
    setDotError(!dotOk)
    const code = [
      next.width && next.aspect ? `${next.width}/${next.aspect}` : '',
      next.rim ? `${(next.construction || 'R').toUpperCase()}${next.rim}` : '',
      `${next.load}${next.speed.toUpperCase()}`,
      dotOk && next.dot ? `DOT ${next.dot}` : '',
    ].filter(Boolean).join(' ')
    let decoded: Sidewall | null = null
    if (code.trim()) {
      try {
        decoded = await api.sidewallText(code)
      } catch {
        decoded = null
      }
    }
    onChange({
      ...(decoded ?? spec ?? ({ element: 'tire_sidewall', confidence: 0 } as Sidewall)),
      raw_text: code || null,
      brand: next.brand || null,
      model: next.model || null,
      image: spec?.image ?? null,
    } as Sidewall)
  }

  const box = (key: keyof Fields, label: string, opts: { mode?: 'numeric' | 'text'; w?: string; max?: number } = {}) => (
    <label className={`flex flex-col gap-1 ${opts.w ?? ''}`}>
      <span className="text-[11px] font-bold tracking-wide text-[#5E5F63] uppercase">{label}</span>
      <input
        value={f[key]}
        inputMode={opts.mode ?? 'numeric'}
        maxLength={opts.max}
        placeholder="–"
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
        onBlur={() => commit(f)}
        className={`h-11 w-full rounded-lg border-[1.5px] bg-white px-2 text-center text-lg font-extrabold text-rodi-dark outline-none focus:border-rodi-dark ${
          key === 'dot' ? (dotError ? 'border-[#C92A2A] bg-[#FDE2E2]' : 'border-[#E0A100] bg-[#FFF8D6]') : 'border-[#C9CACD]'
        } ${f[key] === '' ? 'border-dashed placeholder:text-[#C9CACD]' : ''
        }`}
      />
    </label>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {box('width', t('tyre.width'), { max: 3 })}
        {box('aspect', t('tyre.aspect'), { max: 2 })}
        {box('construction', t('tyre.construction'), { mode: 'text', max: 2 })}
        {box('rim', t('tyre.rim'), { max: 2 })}
        {box('load', t('tyre.load'), { max: 3 })}
        {box('speed', t('tyre.speed'), { mode: 'text', max: 2 })}
        {box('dot', t('tyre.dot'), { max: 4, w: 'col-span-2' })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {box('brand', t('tyre.brand'), { mode: 'text' })}
        {box('model', t('tyre.model'), { mode: 'text' })}
      </div>
      <dl className="grid grid-cols-3 gap-2 text-center text-[13px]">
        <div className="rounded-lg bg-[#F4F4F2] p-2">
          <dt className="text-[11px] text-[#5E5F63] uppercase">{t('tyre.loadKg')}</dt>
          <dd className="font-extrabold">{spec?.load_kg ? `${spec.load_kg} kg` : '—'}</dd>
        </div>
        <div className="rounded-lg bg-[#F4F4F2] p-2">
          <dt className="text-[11px] text-[#5E5F63] uppercase">{t('tyre.maxSpeed')}</dt>
          <dd className="font-extrabold">{spec?.speed_kmh ? `${spec.speed_kmh} km/h` : '—'}</dd>
        </div>
        <div className="rounded-lg bg-[#F4F4F2] p-2">
          <dt className="text-[11px] text-[#5E5F63] uppercase">{t('tyre.made')}</dt>
          <dd className="font-extrabold">{spec?.dot ? t('tyre.weekYear', { w: spec.dot.week, y: spec.dot.year, a: spec.dot.age_years }) : '—'}</dd>
        </div>
      </dl>
      {spec?.image && !spec.width_mm && (
        <p className="rounded-lg bg-[#FFF8D6] p-2 text-[13px] font-bold text-[#7A5B00]">
          ⚠ {t('tyre.notRead', { defaultValue: 'No se ha podido leer la medida en la foto. Acércate al texto del flanco (medida y DOT), con luz de lado, y repite la foto; o escríbela a mano.' })}
        </p>
      )}
      <p className="text-[12px] text-[#5E5F63]">{dotError ? t('tyre.dotInvalid') : t('tyre.dotHelp')}</p>
      {spec?.notes?.map((n) => <p key={n} className="text-[12px] text-[#7A5B00]">⚠ {n}</p>)}
    </div>
  )
}
