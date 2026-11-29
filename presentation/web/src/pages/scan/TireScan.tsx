import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, Camera, Loader2, ScanLine } from 'lucide-react'
import { api, mediaUrl } from '../../api/client'
import type { TirePosition, Zone } from '../../api/types'
import CameraView, { type CameraStep, type StepState } from '../../components/CameraView'
import DepthBars from '../../components/scan/DepthBars'
import LevelChip from '../../components/scan/LevelChip'
import Notice, { makeNotice, type NoticeData } from '../../components/scan/Notice'
import ScanHeader from '../../components/scan/ScanHeader'
import SidewallBoxes from '../../components/scan/SidewallBoxes'
import { formatMm } from '../../config/thresholds'
import { vibrate } from '../../lib/feedback'
import { say, sayDepth } from '../../lib/voice'
import { POSITIONS, tireDepths, tireDone, useScan, ZONES } from '../../store/scan'

type StepId = 'sidewall' | Zone

/** Misma regla que rodi.level4.wear_pattern (2 zonas interior/exterior o 3 con centro), para avisar al momento. */
function wearHint(i: number | null, c: number | null, o: number | null): string | null {
  if (i === null || o === null) return null
  if (Math.abs(i - o) > 1) return i < o ? 'wear.inner' : 'wear.outer'
  if (c === null) return null
  if (c < Math.min(i, o) - 0.8) return 'wear.center'
  if (c > Math.max(i, o) + 0.8) return 'wear.edges'
  return null
}

export default function TireScan() {
  const { position } = useParams()
  const { t } = useTranslation()
  const { draft, updateTire, setGroove, startClock } = useScan()
  // Ráfaga de cámara: flanco + ranuras seguidas, sin cerrar la cámara entre foto y foto
  const [burst, setBurst] = useState<CameraStep[] | null>(null)
  const [status, setStatus] = useState<Record<string, StepState | undefined>>({})
  const [note, setNote] = useState<Record<string, string | undefined>>({})
  const [notice, setNotice] = useState<NoticeData | null>(null)
  const closeNotice = useCallback(() => setNotice(null), [])
  const autoOpened = useRef<string | null>(null)
  const nowDone = POSITIONS.includes(position as TirePosition) ? tireDone(draft.tires[position as TirePosition]) : false
  const wasDone = useRef<boolean>(nowDone)
  const mountedRef = useRef(true)
  const [zoom, setZoom] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const stepFor = (id: StepId): CameraStep =>
    id === 'sidewall'
      ? { id, mode: 'tire', title: t('scan.sidewall'), voice: 'step_sidewall' }
      : { id, mode: 'tread', title: t(`tire.${id}`), voice: `step_${id}` }

  function openBurst(steps: CameraStep[]) {
    if (!steps.length) return
    setStatus((st) => {
      const next = { ...st }
      for (const s0 of steps) next[s0.id] = undefined
      return next
    })
    setBurst(steps)
  }

  // Al entrar en una rueda sin hacer, la cámara se abre solo para la foto rápida del flanco
  useEffect(() => {
    setNotice(null)
    if (!position || autoOpened.current === position) return
    autoOpened.current = position
    const t0 = draft.tires[position as TirePosition]
    if (t0 && !t0.sidewall && !t0.code && Object.keys(t0.grooves).length === 0) openBurst([stepFor('sidewall')])
  }, [position])

  // Rueda terminada: decirlo y a cuál ir después (solo al pasar de "falta algo" a "hecha")
  useEffect(() => {
    if (wasDone.current === false && nowDone) {
      const i = POSITIONS.indexOf(position as TirePosition)
      const next = POSITIONS.slice(i + 1).concat(POSITIONS.slice(0, i)).find((p) => !tireDone(draft.tires[p]))
      say('tire_done', next ? `next_${next}` : 'all_tires_done')
    }
    wasDone.current = nowDone
  }, [nowDone, position])

  if (!POSITIONS.includes(position as TirePosition)) return <Navigate to="/scan/tires" replace />
  const pos = position as TirePosition
  const tire = draft.tires[pos]
  const depth = tireDepths(tire)
  const idx = POSITIONS.indexOf(pos)
  const nextPos = POSITIONS.slice(idx + 1).concat(POSITIONS.slice(0, idx)).find((p) => !tireDone(draft.tires[p]))
  const hint = wearHint(depth.inner, depth.center, depth.outer)
  const s = tire.sidewall
  const busy = (id: StepId) => status[id] === 'busy'
  const missingGrooves = ZONES.filter((z) => typeof tire.grooves[z]?.depth_mm !== 'number')

  /** Cada foto (o ráfaga corta en banda) se analiza en segundo plano mientras el mecánico sigue. */
  async function onStepCapture(file: File, step: CameraStep, _index: number, burstFrames?: File[]) {
    startClock()
    const id = step.id as StepId
    if (mountedRef.current) {
      setStatus((st) => ({ ...st, [id]: 'busy' }))
      setNote((n) => ({ ...n, [id]: undefined }))
    }
    if (id === 'sidewall') {
      try {
        const spec = await api.analyzeSidewall(file)
        updateTire(pos, { sidewall: spec, code: spec.raw_text ?? '' })
        if (!mountedRef.current) return
        const ok = Boolean(spec.width_mm || spec.rim_inches || spec.dot || spec.brand)
        setStatus((st) => ({ ...st, sidewall: ok ? 'ok' : 'warn' }))
        const size = spec.width_mm ? `${spec.width_mm}/${spec.aspect_ratio ?? '?'} R${spec.rim_inches ?? '?'}` : spec.brand ?? ''
        setNote((n) => ({ ...n, sidewall: ok ? size || undefined : undefined }))
        vibrate(ok ? 'success' : 'warning')
        say(ok ? 'sidewall_ok' : 'sidewall_bad')
        if (!ok) {
          const reason = spec.notes?.find((n) => n && n !== 'texto vacío')
          setNotice(makeNotice('warning', reason ? `${t('scan.sidewallError')}: ${reason}` : t('scan.sidewallUnclear')))
        } else {
          setNotice(null)
        }
      } catch (e) {
        if (!mountedRef.current) return
        setStatus((st) => ({ ...st, sidewall: 'error' }))
        vibrate('error')
        say('sidewall_bad')
        setNotice(makeNotice('error', `${t('scan.sidewallError')}: ${(e as Error).message}`))
      }
      return
    }
    try {
      const g = await api.analyzeGroove(id, file, burstFrames)
      setGroove(pos, g)
      if (!mountedRef.current) return
      const state: StepState = g.depth_mm === null ? 'error' : g.quality_warnings.length || g.method === 'vlm' ? 'warn' : 'ok'
      setStatus((st) => ({ ...st, [id]: state }))
      setNote((n) => ({ ...n, [id]: g.depth_mm === null ? undefined : `${formatMm(g.depth_mm)} mm` }))
      vibrate(state === 'ok' ? 'success' : state === 'warn' ? 'warning' : 'error')
      if (g.depth_mm === null) {
        // "moneda entera a la vista" (lector nuevo): foto con el ángulo equivocado, no falta la moneda
        const wrongAngle = g.quality_warnings.some((w) => w.toLowerCase().includes('moneda entera'))
        say(wrongAngle ? 'coin_retake' : 'coin_missing')
      } else {
        sayDepth(g.depth_mm, ...(g.depth_mm < 1.6 ? ['below_legal'] : []), ...(state === 'warn' ? ['check'] : []))
      }
      if (g.depth_mm === null) setNotice(makeNotice('error', t('scan.coinMissing', { zone: t(`tire.${id}`) })))
    } catch (e) {
      if (!mountedRef.current) return
      setStatus((st) => ({ ...st, [id]: 'error' }))
      vibrate('error')
      say('error')
      setNotice(makeNotice('error', `${t('scan.grooveError')}: ${(e as Error).message}`))
    }
  }

  function setManual(zone: Zone, value: string) {
    const v = value.trim() === '' ? null : Number(value.replace(',', '.'))
    const prev = tire.grooves[zone]
    if (v === (prev?.depth_mm ?? null)) return // sin cambios: se mantiene la medida de la moneda
    setGroove(pos, {
      zone,
      depth_mm: v === null || Number.isNaN(v) ? null : Math.min(10, Math.max(0, v)),
      method: 'manual',
      image: prev?.image ?? null,
      debug_image: prev?.debug_image ?? null,
      quality_warnings: [],
    })
  }

  const anyBusy = Object.values(status).some((v) => v === 'busy')

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ScanHeader back="/scan/tires" step={t('scan.wheelOf', { n: idx + 1 })} title={t(`tire.${pos}`)} />

      <Notice notice={notice} onClose={closeNotice} />

      {anyBusy && !burst && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-[#E6EEFB] p-3 text-sm font-semibold text-[#1F4E9C]">
          <Loader2 size={18} className="animate-spin" /> {t('scan.analyzingPhotos')}
        </p>
      )}

      {/* ---------- Flanco (niveles 1 y 2) ---------- */}
      <section className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.sidewall')}</h2>
          {s?.confidence ? <span className="text-xs text-[#5E5F63]">{t('scan.confidence', { n: Math.round(s.confidence * 100) })}</span> : null}
        </div>
        <button
          type="button"
          onClick={() => openBurst([stepFor('sidewall')])}
          disabled={busy('sidewall')}
          className="flex h-12 items-center justify-center gap-2 rounded-xl bg-rodi-dark font-bold text-white disabled:opacity-60"
        >
          {busy('sidewall') ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
          {busy('sidewall') ? t('scan.reading') : s ? t('scan.retakeSidewall') : t('scan.sidewallPhoto')}
        </button>
        <SidewallBoxes spec={s} onChange={(spec) => updateTire(pos, { sidewall: spec, code: spec.raw_text ?? '' })} />
        {s && s.age_status && s.age_status !== 'ok' && (
          <p className="rounded-lg bg-[#FFF4C2] p-2 text-sm font-semibold text-[#7A5B00]">{t(`scan.age_${s.age_status}`)}</p>
        )}
      </section>

      {/* ---------- Banda (nivel 3 · opcional) ---------- */}
      <section className="flex flex-col gap-3 rounded-2xl bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.tread')}</h2>
          <span className="rounded-full bg-[#F4F4F2] px-2.5 py-0.5 text-xs font-semibold text-[#5E5F63]">
            {t('scan.optional')}
          </span>
        </div>
        <p className="text-sm leading-snug text-[#3F4044]">{t('scan.protocol')}</p>
        <button
          type="button"
          onClick={() => openBurst((missingGrooves.length ? missingGrooves : ZONES).map(stepFor))}
          disabled={ZONES.some((z) => busy(z))}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-rodi-dark bg-[#F4F4F2] font-bold text-rodi-dark disabled:opacity-60"
        >
          <Camera size={19} />
          {missingGrooves.length === 0
            ? t('scan.retakeBothGrooves')
            : missingGrooves.length === ZONES.length
              ? t('scan.measureBothGrooves')
              : t('scan.takeAll', { count: missingGrooves.length })}
        </button>
        {ZONES.map((zone) => {
          const g = tire.grooves[zone]
          return (
            <div key={zone} className="flex flex-col gap-2 border-t border-[#EDEDEA] pt-3">
              <div className="flex items-center gap-2">
                <span className="w-20 font-bold">{t(`tire.${zone}`)}</span>
                <button
                  type="button"
                  onClick={() => openBurst([stepFor(zone)])}
                  disabled={busy(zone)}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-rodi-yellow font-bold text-rodi-dark disabled:opacity-60"
                >
                  {busy(zone) ? <Loader2 size={18} className="animate-spin" /> : <ScanLine size={18} />}
                  {busy(zone) ? t('scan.measuring') : g?.image ? t('common.retake') : t('scan.photo')}
                </button>
                <label className="sr-only" htmlFor={`d-${pos}-${zone}`}>{t('scan.depthOf', { zone: t(`tire.${zone}`) })}</label>
                <input
                  id={`d-${pos}-${zone}`}
                  key={`${pos}-${zone}-${g?.depth_mm ?? ''}`}
                  inputMode="decimal"
                  defaultValue={g?.depth_mm === null || g?.depth_mm === undefined ? '' : formatMm(g.depth_mm)}
                  onBlur={(e) => setManual(zone, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  placeholder="mm"
                  className="h-11 w-[72px] rounded-xl border-[1.5px] border-[#C9CACD] text-center text-lg font-extrabold outline-none focus:border-rodi-dark"
                />
              </div>

              {g && (
                <div className="flex flex-col gap-2">
                  {g.debug_image ? (
                    <button type="button" onClick={() => setZoom(mediaUrl(g.debug_image))} aria-label={t('scan.seeDetection')} className="relative">
                      <img src={mediaUrl(g.debug_image) ?? ''} alt={t('scan.detectionLegend')} className="max-h-56 w-full rounded-xl bg-black object-contain" />
                      <span className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-[11px] font-semibold text-white">{t('scan.detectionShort')}</span>
                    </button>
                  ) : g.image ? (
                    <div className="relative">
                      <img src={mediaUrl(g.image) ?? ''} alt="" className="max-h-40 w-full rounded-xl bg-black object-contain opacity-80" />
                      <span className="absolute inset-x-2 bottom-2 rounded-md bg-[#A11D1D] px-2 py-1 text-center text-[12px] font-bold text-white">{t('scan.noCoinProof')}</span>
                    </div>
                  ) : null}
                  <div className="flex flex-1 flex-col gap-1 text-[13px]">
                    <span className="flex items-center gap-2">
                      <strong className="text-base">{formatMm(g.depth_mm)} mm</strong>
                      <LevelChip mm={g.depth_mm} small />
                    </span>
                    <span className="text-[#5E5F63]">
                      {g.depth_mm === null ? t('scan.coinNotFound') : t(`method.${g.method}`, { defaultValue: g.method })}
                    </span>
                    {g.quality_warnings.map((w) => (
                      <span key={w} className="text-[#7A5B00]">⚠ {w}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </section>

      <DepthBars {...depth} />

      {hint && (
        <p className="flex items-start gap-2 rounded-xl bg-[#FFF4C2] p-3 text-sm font-semibold text-[#7A5B00]">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          {t(hint)}
        </p>
      )}

      <Link
        to={nextPos ? `/scan/tire/${nextPos}` : '/scan/summary'}
        className={`mt-2 flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold text-rodi-dark ${tireDone(tire) ? 'bg-rodi-yellow' : 'border-[1.5px] border-rodi-dark bg-white'}`}
      >
        {!tireDone(tire) && <span>{t('scan.skipThisTyre')} · </span>}
        {nextPos ? t('scan.nextWheel', { wheel: t(`tire.${nextPos}`) }) : t('scan.nextSummary')}
        <ArrowRight size={20} strokeWidth={2.6} />
      </Link>
      <Link to="/scan/tires" className="py-2 text-center text-sm font-semibold underline">
        {t('scan.backToWheels')}
      </Link>

      {burst && (
        <CameraView
          mode={burst[0].mode}
          title={burst[0].title}
          subtitle={t(`tire.${pos}`)}
          steps={burst}
          stepStatus={status}
          stepNote={note}
          onStepCapture={onStepCapture}
          onClose={() => setBurst(null)}
        />
      )}

      {zoom && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))]"
          role="dialog"
          aria-modal="true"
        >
          <img src={zoom} alt={t('scan.seeDetection')} className="max-h-[75vh] w-full rounded-xl object-contain" />
          <p className="text-center text-sm text-white">{t('scan.detectionLegend')}</p>
          <button type="button" onClick={() => setZoom(null)} className="h-12 rounded-xl bg-white px-6 font-bold text-rodi-dark">
            {t('common.close')}
          </button>
        </div>
      )}
    </div>
  )
}
