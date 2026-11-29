import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, CheckCircle2, Gauge, Loader2 } from 'lucide-react'
import { api } from '../../api/client'
import type { Inspection, Sidewall, TirePosition, WearForecast } from '../../api/types'
import CarDiagram, { type WheelInfo } from '../../components/scan/CarDiagram'
import ScanHeader from '../../components/scan/ScanHeader'
import WearForecastCard from '../../components/scan/WearForecastCard'
import { formatMm, minDepth } from '../../config/thresholds'
import { POSITIONS, sidewallDone, tireDepths, tireDone, tireSizeLabel, toInspection, useScan } from '../../store/scan'

function formatDotSummary(sw: Sidewall | null | undefined, yearsLabel: (n: number) => string): string | null {
  if (!sw?.dot) return null
  if (typeof sw.dot === 'string') return `DOT ${sw.dot}`
  const d = sw.dot as unknown as Record<string, unknown>
  const week = typeof d.week === 'number' ? String(d.week).padStart(2, '0') : null
  const year = typeof d.year === 'number' ? String(d.year) : null
  const age = typeof d.age_years === 'number' ? Math.floor(d.age_years) : null
  const raw =
    typeof d.raw === 'string'
      ? d.raw
      : typeof d.code === 'string'
        ? d.code
        : week && year
          ? `${week}${year.slice(-2)}`
          : null
  if (raw && age !== null) return `DOT ${raw} · ${yearsLabel(age)}`
  if (raw) return `DOT ${raw}`
  if (age !== null) return yearsLabel(age)
  return null
}

/** Resumen de las 4 ruedas (nivel 4): flanco, dibujo opcional (interior/exterior) y km estimados. */
export default function Summary() {
  const { t } = useTranslation()
  const { draft } = useScan()
  const [result, setResult] = useState<Inspection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forecasts, setForecasts] = useState<WearForecast[]>([])

  const evalKey = JSON.stringify([draft.plate, draft.kind, draft.tires, draft.damages])

  useEffect(() => {
    let cancelled = false
    setError(null)
    const inspection = toInspection(draft)
    api
      .evaluate(inspection)
      .then((r) => {
        if (!cancelled) setResult(r)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
    if (draft.plate.trim()) {
      api
        .wearForecast(draft.plate, inspection)
        .then((f) => {
          if (!cancelled) setForecasts(f)
        })
        .catch(() => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [evalKey])

  const wheels = Object.fromEntries(
    POSITIONS.map((p) => {
      const tr = draft.tires[p]
      const d = tireDepths(tr)
      return [p, { min: minDepth([d.inner, d.center, d.outer]), done: tireDone(tr), sizeLabel: tireSizeLabel(tr) }]
    }),
  ) as Record<TirePosition, WheelInfo>

  const replace = result?.tires.filter((x) => x.status === 'replace') ?? []
  const watch = result?.tires.filter((x) => x.status === 'watch') ?? []
  const oldTires =
    result?.tires.filter((x) => x.reasons.includes('old_tire') || (x.sidewall?.age_status && x.sidewall.age_status !== 'ok')) ?? []
  const illegal = result?.tires.some((x) => x.reasons.includes('below_legal_min'))
  const alignment = result?.quote.some((q) => q.price_code === 'alignment')
  const anyTread = POSITIONS.some((p) => wheels[p].min !== null)
  const sidewallsCount = POSITIONS.filter((p) => sidewallDone(draft.tires[p])).length
  const doneCount = POSITIONS.filter((p) => wheels[p].done).length
  const noneScanned = doneCount === 0 && !anyTread && sidewallsCount === 0
  const sizes = new Set(
    POSITIONS.map((p) => draft.tires[p].sidewall)
      .filter((s) => s?.width_mm)
      .map((s) => `${s!.width_mm}/${s!.aspect_ratio ?? '?'} R${s!.rim_inches ?? '?'}`),
  )
  const hasWarn = replace.length > 0 || watch.length > 0 || oldTires.length > 0

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ScanHeader back="/scan/tires" step={t('scan.step', { n: 2 })} title={t('scan.summaryTitle')} />

      {!result && !error && (
        <p className="flex items-center gap-2 rounded-xl bg-white p-4 font-semibold">
          <Loader2 className="animate-spin" size={20} /> {t('scan.evaluating')}
        </p>
      )}
      {error && <p role="alert" className="rounded-xl bg-[#FDE2E2] p-3 text-sm text-[#A11D1D]">{t('scan.backendError')}: {error}</p>}

      {result && (
        <section
          className={`flex items-center gap-3 rounded-2xl p-4 ${
            replace.length
              ? 'bg-[#FFE4D3] text-[#7A2E00]'
              : hasWarn
                ? 'bg-[#FFF4C2] text-[#7A5B00]'
                : noneScanned
                  ? 'bg-[#EDEDEA] text-[#3F4044]'
                  : 'bg-[#E3F4EA] text-[#1B6B3A]'
          }`}
        >
          {hasWarn ? (
            <AlertTriangle size={28} className="shrink-0" />
          ) : noneScanned ? (
            <Gauge size={28} className="shrink-0 text-[#5E5F63]" />
          ) : (
            <CheckCircle2 size={28} className="shrink-0" />
          )}
          <span className="flex flex-col">
            <strong className="text-base">
              {replace.length
                ? t('scan.changeN', { count: replace.length }) + (alignment ? ` + ${t('scan.alignment')}` : '')
                : oldTires.length
                  ? t('scan.watchOldTires', { count: oldTires.length })
                  : watch.length
                    ? t('scan.watchTires', { count: watch.length })
                    : noneScanned
                      ? t('scan.noTiresScanned', { defaultValue: 'Neumáticos sin escanear' })
                      : !anyTread && sidewallsCount > 0
                        ? t('scan.quickScanReady', { count: sidewallsCount })
                        : t('scan.allGood')}
            </strong>
            {illegal && <span className="text-sm font-bold">{t('scan.illegalWarning')}</span>}
            {!hasWarn && !anyTread && sidewallsCount > 0 && (
              <span className="text-xs font-medium opacity-90">{t('scan.quickScanSub')}</span>
            )}
          </span>
        </section>
      )}

      <CarDiagram wheels={wheels} linkTo={(p) => `/scan/tire/${p}`} />

      {result && (
        <section className="flex flex-col rounded-2xl bg-white px-4 py-1">
          {result.tires.map((tr) => {
            const draftTire = draft.tires[tr.position]
            const sw = tr.sidewall ?? draftTire.sidewall
            const sizeLabel = tireSizeLabel(draftTire)
            const dotLabel = formatDotSummary(sw, (n) => t('scan.years', { n }))
            const specParts = [
              sizeLabel,
              sw?.brand && sizeLabel !== sw.brand ? sw.brand : null,
              dotLabel,
            ].filter(Boolean) as string[]
            const d = tireDepths(draftTire)
            const innerMm = tr.tread?.depth_mm?.inner ?? d.inner
            const outerMm = tr.tread?.depth_mm?.outer ?? d.outer
            const hasBothZones = innerMm !== null && outerMm !== null
            const wearLabel = tr.wear_explanation ?? (hasBothZones ? t('wear.even') : null)
            const minMm = tr.tread?.min_depth_mm ?? wheels[tr.position].min
            const ageWarn =
              sw?.age_status && sw.age_status !== 'ok'
                ? t(`scan.age_${sw.age_status}`)
                : tr.reasons.includes('old_tire')
                  ? t('scan.age_revisar')
                  : null

            return (
              <div key={tr.position} className="flex items-start gap-3 border-b border-[#EDEDEA] py-3 last:border-0">
                <span className="w-24 shrink-0 text-sm font-bold">{t(`tire.${tr.position}`)}</span>
                <span className="flex flex-1 flex-col gap-0.5 text-[13px] text-[#3F4044]">
                  {specParts.length > 0 && <strong className="text-rodi-dark">{specParts.join(' · ')}</strong>}
                  {minMm !== null ? (
                    <span className={tr.wear_explanation && tr.wear_explanation !== 'Desgaste uniforme' ? 'font-semibold text-[#7A5B00]' : ''}>
                      {wearLabel ? `${formatMm(minMm)} mm · ${wearLabel}` : `${formatMm(minMm)} mm`}
                    </span>
                  ) : (
                    <span className="text-[#5E5F63]">
                      {sidewallDone(draftTire) ? t('scan.treadSkippedOptional') : t('scan.noTread')}
                    </span>
                  )}
                  {typeof tr.remaining_km_estimate === 'number' && (
                    <span className="flex items-center gap-1 text-[#5E5F63]">
                      <Gauge size={14} /> {t('scan.kmLeft', { km: tr.remaining_km_estimate.toLocaleString('es-ES') })}
                    </span>
                  )}
                  {ageWarn && <span className="font-semibold text-[#7A5B00]">⚠ {ageWarn}</span>}
                </span>
              </div>
            )
          })}
        </section>
      )}

      <WearForecastCard forecasts={forecasts} />

      {sizes.size > 1 && (
        <p className="rounded-xl bg-[#FFF4C2] p-3 text-sm font-semibold text-[#7A5B00]">{t('scan.mixedSizes', { sizes: [...sizes].join(', ') })}</p>
      )}

      <Link
        to="/scan/video"
        className="mt-auto flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark"
      >
        {t('scan.nextVideo')}
        <ArrowRight size={20} strokeWidth={2.6} />
      </Link>
    </div>
  )
}
