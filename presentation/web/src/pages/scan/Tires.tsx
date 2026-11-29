import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'
import type { TirePosition } from '../../api/types'
import CarDiagram, { type WheelInfo } from '../../components/scan/CarDiagram'
import ScanHeader from '../../components/scan/ScanHeader'
import { minDepth } from '../../config/thresholds'
import { POSITIONS, tireDepths, tireDone, tireSizeLabel, useScan } from '../../store/scan'

/** Paso 2: elegir rueda. Cada una: foto rápida del flanco + dibujo opcional (interior y exterior). */
export default function Tires() {
  const { t } = useTranslation()
  const { draft } = useScan()
  const done = POSITIONS.filter((p) => tireDone(draft.tires[p]))
  const next = POSITIONS.find((p) => !tireDone(draft.tires[p]))

  const wheels = Object.fromEntries(
    POSITIONS.map((p) => {
      const tr = draft.tires[p]
      const d = tireDepths(tr)
      return [
        p,
        {
          min: minDepth([d.inner, d.center, d.outer]),
          done: tireDone(tr),
          highlight: p === next,
          sizeLabel: tireSizeLabel(tr),
        },
      ]
    }),
  ) as Record<TirePosition, WheelInfo>

  return (
    <div className="flex min-h-full flex-col gap-4">
      <ScanHeader back="/scan/plate" step={t('scan.step', { n: 2 })} title={t('scan.tyresTitle')} />
      <div className="flex items-baseline justify-between px-1">
        <h1 className="text-2xl font-extrabold">{t('scan.tapAWheel')}</h1>
        <span className="text-sm font-semibold text-[#5E5F63]">{t('scan.doneCount', { n: done.length })}</span>
      </div>

      <CarDiagram wheels={wheels} linkTo={(p) => `/scan/tire/${p}`} />

      <p className="rounded-xl bg-white p-3 text-sm leading-snug text-[#3F4044]">{t('scan.protocolShort')}</p>

      <div className="mt-auto flex flex-col gap-2">
        {next && (
          <Link
            to={`/scan/tire/${next}`}
            className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark"
          >
            {t('scan.scanWheel', { wheel: t(`tire.${next}`) })}
          </Link>
        )}
        <Link
          to={done.length ? '/scan/summary' : '/scan/video'}
          className={`flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold ${
            next ? 'border-[1.5px] border-rodi-dark bg-white text-rodi-dark' : 'bg-rodi-yellow text-rodi-dark'
          }`}
        >
          {done.length === 0 ? t('scan.skipTyres') : next ? t('scan.summaryWithMissing', { n: 4 - done.length }) : t('scan.nextSummary')}
          <ArrowRight size={20} strokeWidth={2.6} />
        </Link>
      </div>
    </div>
  )
}
