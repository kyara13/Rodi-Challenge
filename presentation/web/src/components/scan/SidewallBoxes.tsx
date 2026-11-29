import { useEffect, useRef, useState } from 'react'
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
  dot:
    s?.dot && typeof s.dot.week === 'number' && typeof s.dot.year === 'number'
      ? `${String(s.dot.week).padStart(2, '0')}${String(s.dot.year % 100).padStart(2, '0')}`
      : '',
  brand: s?.brand ?? '',
  model: s?.model ?? '',
})

const isValidDot = (dot: string) =>
  dot === '' || (/^\d{4}$/.test(dot) && +dot.slice(0, 2) >= 1 && +dot.slice(0, 2) <= 53)

function parsePosInt(v: string): number | null {
  const s = v.trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

function parseLocalDot(code: string): Sidewall['dot'] {
  if (!/^\d{4}$/.test(code)) return null
  const week = Number(code.slice(0, 2))
  if (week < 1 || week > 53) return null
  const yy = Number(code.slice(2, 4))
  const curYear = new Date().getFullYear()
  const year = 2000 + yy <= curYear + 1 ? 2000 + yy : 1900 + yy
  const madeMs = new Date(year, 0, 1 + (week - 1) * 7).getTime()
  const age_years = Math.max(0, Math.round(((Date.now() - madeMs) / (365.25 * 86_400_000)) * 10) / 10)
  return { raw: code, week, year, age_years } as NonNullable<Sidewall['dot']>
}

function buildRawCode(next: Fields, dotOk: boolean): string {
  const w = next.width.trim()
  const a = next.aspect.trim()
  const sizePart = w && a ? `${w}/${a}` : w || (a ? `/${a}` : '')
  const cons = next.construction.trim().toUpperCase()
  const r = next.rim.trim()
  const rimPart = r ? `${cons || 'R'}${r}` : cons
  const loadSpeed = `${next.load.trim()}${next.speed.trim().toUpperCase()}`
  const dotPart = dotOk && next.dot.trim() ? `DOT ${next.dot.trim()}` : ''
  return [sizePart, rimPart, loadSpeed, dotPart].filter(Boolean).join(' ')
}

function buildSidewall(next: Fields, base: Sidewall | null, decoded: Sidewall | null, fullSizeDecoded = false): Sidewall {
  const dotCode = next.dot.trim()
  const dotOk = isValidDot(dotCode)
  const raw = buildRawCode(next, dotOk)
  const width_mm = parsePosInt(next.width)
  const aspect_ratio = parsePosInt(next.aspect)
  const construction = next.construction.trim().toUpperCase() || (rHasRim(next) ? 'R' : null)
  const rim_inches = parsePosInt(next.rim)
  const load_index = parsePosInt(next.load)
  const speed_rating = next.speed.trim().toUpperCase() || null
  const brand = next.brand.trim() || null
  const model = next.model.trim() || null

  const load_kg = load_index !== null ? (decoded?.load_kg ?? (load_index === base?.load_index ? base?.load_kg ?? null : null)) : null
  const speed_kmh = speed_rating ? (decoded?.speed_kmh ?? (speed_rating === base?.speed_rating ? base?.speed_kmh ?? null : null)) : null
  const dot = dotOk && dotCode ? (decoded?.dot ?? parseLocalDot(dotCode)) : null
  const age_status =
    dotOk && dotCode
      ? (decoded?.age_status ?? (dot && dot.age_years >= 10 ? 'cambiar' : dot && dot.age_years >= 5 ? 'revisar' : 'ok'))
      : 'ok'

  return {
    ...(base ?? ({ element: 'tire_sidewall', confidence: 0, notes: [] } as unknown as Sidewall)),
    element: 'tire_sidewall',
    raw_text: raw || null,
    width_mm,
    aspect_ratio,
    construction,
    rim_inches,
    load_index,
    load_kg,
    speed_rating,
    speed_kmh,
    dot,
    age_status,
    brand,
    model,
    image: base?.image ?? null,
    confidence: base?.image ? (base.confidence || 0.8) : raw || brand ? 1 : 0,
    notes: fullSizeDecoded ? (decoded?.notes?.filter((n) => n !== 'texto vacío') ?? []) : (base?.notes?.filter((n) => n !== 'texto vacío') ?? []),
  } as Sidewall
}

function rHasRim(next: Fields): boolean {
  return Boolean(next.rim.trim())
}

/**
 * Lo que dice el flanco, casilla por casilla (como en la diapositiva de Rodi).
 * La foto las rellena; el mecánico puede escribirlas o corregirlas a mano.
 * Al cambiar una casilla se recalculan carga en kg, velocidad en km/h y edad (nivel 1, sin IA).
 */
export default function SidewallBoxes({ spec, onChange }: { spec: Sidewall | null; onChange: (s: Sidewall) => void }) {
  const { t } = useTranslation()
  const [f, setF] = useState<Fields>(() => fromSpec(spec))
  const [dotError, setDotError] = useState(false)
  const fRef = useRef<Fields>(f)
  const specRef = useRef<Sidewall | null>(spec)
  specRef.current = spec
  const lastEmittedRef = useRef<Sidewall | null>(spec)
  const seqRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  // Solo sincronizar cuando `spec` cambia desde fuera (ej. foto del flanco con VLM), nunca desde nuestra propia edición
  useEffect(() => {
    if (spec === lastEmittedRef.current) return
    lastEmittedRef.current = spec
    const next = fromSpec(spec)
    fRef.current = next
    setF(next)
    setDotError(false)
  }, [spec])

  async function enrichFromBackend(next: Fields, mySeq: number) {
    const dotCode = next.dot.trim()
    const dotOk = isValidDot(dotCode)
    const hasFullSize = Boolean(next.width.trim() && next.aspect.trim() && next.rim.trim())
    const hasExtra = Boolean((dotOk && dotCode) || next.load.trim() || next.speed.trim())
    if (!hasFullSize && !hasExtra) return

    const query = hasFullSize
      ? buildRawCode(next, dotOk)
      : ['205/55 R16', `${next.load.trim()}${next.speed.trim().toUpperCase()}`, dotOk && dotCode ? `DOT ${dotCode}` : '']
          .filter(Boolean)
          .join(' ')

    try {
      const decoded = await api.sidewallText(query)
      if (!mountedRef.current || seqRef.current !== mySeq) return
      const enriched = buildSidewall(fRef.current, specRef.current, decoded, hasFullSize)
      lastEmittedRef.current = enriched
      onChange(enriched)
    } catch {
      /* sin conexión: se mantienen los campos directos introducidos a mano */
    }
  }

  function handleFieldChange(key: keyof Fields, value: string) {
    const next = { ...fRef.current, [key]: value }
    fRef.current = next
    const mySeq = ++seqRef.current
    setF(next)
    if (key === 'dot' && dotError && isValidDot(value.trim())) {
      setDotError(false)
    }
    const immediate = buildSidewall(next, specRef.current, null)
    lastEmittedRef.current = immediate
    onChange(immediate)

    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      void enrichFromBackend(fRef.current, mySeq)
    }, 350)
  }

  function commit(next: Fields) {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const dotOk = isValidDot(next.dot.trim())
    setDotError(!dotOk)
    const mySeq = ++seqRef.current
    const immediate = buildSidewall(next, specRef.current, null)
    lastEmittedRef.current = immediate
    onChange(immediate)
    void enrichFromBackend(next, mySeq)
  }

  const box = (key: keyof Fields, label: string, opts: { mode?: 'numeric' | 'text'; w?: string; ph?: string; max?: number } = {}) => (
    <label className={`flex flex-col gap-1 ${opts.w ?? ''}`}>
      <span className="text-[11px] font-bold tracking-wide text-[#5E5F63] uppercase">{label}</span>
      <input
        value={f[key]}
        inputMode={opts.mode ?? 'numeric'}
        maxLength={opts.max}
        placeholder={opts.ph}
        onChange={(e) => handleFieldChange(key, e.target.value)}
        onBlur={() => commit(fRef.current)}
        className={`h-11 w-full rounded-lg border-[1.5px] bg-white px-2 text-center text-lg font-extrabold text-rodi-dark outline-none focus:border-rodi-dark ${
          key === 'dot' ? (dotError ? 'border-[#C92A2A] bg-[#FDE2E2]' : 'border-[#E0A100] bg-[#FFF8D6]') : 'border-[#C9CACD]'
        }`}
      />
    </label>
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {box('width', t('tyre.width'), { ph: '205', max: 3 })}
        {box('aspect', t('tyre.aspect'), { ph: '55', max: 2 })}
        {box('construction', t('tyre.construction'), { mode: 'text', ph: 'R', max: 2 })}
        {box('rim', t('tyre.rim'), { ph: '16', max: 2 })}
        {box('load', t('tyre.load'), { ph: '91', max: 3 })}
        {box('speed', t('tyre.speed'), { mode: 'text', ph: 'V', max: 2 })}
        {box('dot', t('tyre.dot'), { ph: '3423', max: 4, w: 'col-span-2' })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {box('brand', t('tyre.brand'), { mode: 'text', ph: 'Michelin' })}
        {box('model', t('tyre.model'), { mode: 'text', ph: 'Primacy 4' })}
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
      <p className="text-[12px] text-[#5E5F63]">{dotError ? t('tyre.dotInvalid') : t('tyre.dotHelp')}</p>
      {spec?.notes?.map((n) => <p key={n} className="text-[12px] text-[#7A5B00]">⚠ {n}</p>)}
    </div>
  )
}
