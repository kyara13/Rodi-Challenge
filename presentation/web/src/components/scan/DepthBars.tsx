import { useTranslation } from 'react-i18next'
import { DEPTH_NEW_MM, depthColor, formatMm, minDepth } from '../../config/thresholds'
import LevelChip from './LevelChip'

interface Props {
  inner: number | null
  center: number | null
  outer: number | null
}

const SCALE = [
  { from: 0, to: 1.6, color: '#C92A2A' },
  { from: 1.6, to: 3, color: '#E8590C' },
  { from: 3, to: 4, color: '#E0A100' },
  { from: 4, to: DEPTH_NEW_MM, color: '#2F9E44' },
]

/** Profundidad del dibujo en las 2 zonas activas (o 3 si incluye centro) con la escala de Rodi debajo. */
export default function DepthBars({ inner, center, outer }: Props) {
  const { t } = useTranslation()
  const zones =
    center !== null
      ? [
          { key: 'inner', v: inner },
          { key: 'center', v: center },
          { key: 'outer', v: outer },
        ]
      : [
          { key: 'inner', v: inner },
          { key: 'outer', v: outer },
        ]
  const min = minDepth([inner, center, outer])
  const pct = (v: number) => `${Math.min(100, (v / DEPTH_NEW_MM) * 100)}%`

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.treadDepth')}</span>
        <LevelChip mm={min} />
      </div>

      <div
        className={`grid h-40 ${center !== null ? 'grid-cols-3' : 'grid-cols-2'} items-end gap-3`}
        role="img"
        aria-label={zones.map((z) => `${t(`tire.${z.key}`)} ${formatMm(z.v)} mm`).join(', ')}
      >
        {zones.map((z) => (
          <div key={z.key} className="flex h-full flex-col items-center justify-end gap-1.5">
            <span className="text-xl font-extrabold">{formatMm(z.v)}</span>
            <div
              className="w-full rounded-t-lg rounded-b-sm"
              style={{ height: z.v === null ? 6 : `calc(${pct(z.v)} * 0.75)`, background: depthColor(z.v), minHeight: 6 }}
            />
            <span className="text-xs font-bold tracking-wide text-[#5E5F63] uppercase">{t(`tire.${z.key}`)}</span>
          </div>
        ))}
      </div>

      <div aria-hidden="true" className="flex flex-col gap-1">
        <div className="relative flex h-3 overflow-hidden rounded-md">
          {SCALE.map((s) => (
            <div key={s.from} style={{ width: `${((s.to - s.from) / DEPTH_NEW_MM) * 100}%`, background: s.color }} />
          ))}
          {min !== null && (
            <div className="absolute top-[-3px] h-[18px] w-[3px] rounded bg-rodi-dark" style={{ left: `calc(${pct(min)} - 1px)` }} />
          )}
        </div>
        <div className="relative h-4 text-[11px] text-[#5E5F63]">
          {[0, 1.6, 3, 4].map((v) => (
            <span key={v} className="absolute" style={{ left: pct(v) }}>
              {formatMm(v).replace(',0', '')}
            </span>
          ))}
          <span className="absolute right-0">{t('scan.newTyre')}</span>
        </div>
      </div>
    </section>
  )
}
