import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowRight, CheckCircle2, Gauge, Loader2 } from 'lucide-react'
import { api } from '../../api/client'
import type { Inspection, TirePosition, WearForecast } from '../../api/types'
import CarDiagram, { type WheelInfo } from '../../components/scan/CarDiagram'
import ScanHeader from '../../components/scan/ScanHeader'
import WearForecastCard from '../../components/scan/WearForecastCard'
import { minDepth } from '../../config/thresholds'
import { POSITIONS, tireDepths, tireDone, toInspection, useScan } from '../../store/scan'

/** Resumen de las 4 ruedas (nivel 4): estado, causa del desgaste y km aproximados hasta 1,6 mm. */
export default function Summary() {
  const { t } = useTranslation()
  const { draft } = useScan()
  const [result, setResult] = useState<Inspection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forecasts, setForecasts] = useState<WearForecast[]>([])

  useEffect(() => {
    let cancelled = false
    api
      .evaluate(toInspection(draft))
      .then((r) => !cancelled && setResult(r))
      .catch((e: Error) => !cancelled && setError(e.message))
    api
      .wearForecast(draft.plate, toInspection(draft))
      .then((f) => !cancelled && setForecasts(f))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // Solo al entrar: el borrador no cambia en esta pantalla
  }, [])

  const wheels = Object.fromEntries(
    POSITIONS.map((p) => {
      const d = tireDepths(draft.tires[p])
      return [p, { min: minDepth([d.inner, d.center, d.outer]), done: tireDone(draft.tires[p]) }]
    }),
  ) as Record<TirePosition, WheelInfo>

  const replace = result?.tires.filter((x) => x.status === 'replace') ?? []
  const illegal = result?.tires.some((x) => x.reasons.includes('below_legal_min'))
  const alignment = result?.quote.some((q) => q.price_code === 'alignment')
  const sizes = new Set(
    POSITIONS.map((p) => draft.tires[p].sidewall)
      .filter((s) => s?.width_mm)
      .map((s) => `${s!.width_mm}/${s!.aspect_ratio} R${s!.rim_inches}`),
  )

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
          className={`flex items-center gap-3 rounded-2xl p-4 ${replace.length ? 'bg-[#FFE4D3] text-[#7A2E00]' : 'bg-[#E3F4EA] text-[#1B6B3A]'}`}
        >
          {replace.length ? <AlertTriangle size={28} className="shrink-0" /> : <CheckCircle2 size={28} className="shrink-0" />}
          <span className="flex flex-col">
            <strong className="text-base">
              {replace.length
                ? t('scan.changeN', { count: replace.length }) + (alignment ? ` + ${t('scan.alignment')}` : '')
                : t('scan.allGood')}
            </strong>
            {illegal && <span className="text-sm font-bold">{t('scan.illegalWarning')}</span>}
          </span>
        </section>
      )}

      <CarDiagram wheels={wheels} linkTo={(p) => `/scan/tire/${p}`} />

      {result && (
        <section className="flex flex-col rounded-2xl bg-white px-4 py-1">
          {result.tires.map((tr) => (
            <div key={tr.position} className="flex items-start gap-3 border-b border-[#EDEDEA] py-3 last:border-0">
              <span className="w-24 shrink-0 text-sm font-bold">{t(`tire.${tr.position}`)}</span>
              <span className="flex flex-1 flex-col gap-0.5 text-[13px] text-[#3F4044]">
                <span className={tr.wear_explanation && tr.wear_explanation !== 'Desgaste uniforme' ? 'font-semibold text-[#7A5B00]' : ''}>
                  {tr.wear_explanation ?? t('scan.noTread')}
                </span>
                {typeof tr.remaining_km_estimate === 'number' && (
                  <span className="flex items-center gap-1 text-[#5E5F63]">
                    <Gauge size={14} /> {t('scan.kmLeft', { km: tr.remaining_km_estimate.toLocaleString('es-ES') })}
                  </span>
                )}
              </span>
            </div>
          ))}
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
