import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check } from 'lucide-react'
import type { TirePosition } from '../../api/types'
import { depthLevel, formatMm, LEVEL_STYLE } from '../../config/thresholds'
import LevelChip from './LevelChip'

export interface WheelInfo {
  min: number | null
  done: boolean
  highlight?: boolean
  sizeLabel?: string | null
}

/** Coche visto desde arriba con las 4 ruedas: cada tarjeta lleva a escanear o corregir esa rueda. */
export default function CarDiagram({ wheels, linkTo }: { wheels: Record<TirePosition, WheelInfo>; linkTo: (p: TirePosition) => string }) {
  const { t } = useTranslation()

  const card = (p: TirePosition) => {
    const w = wheels[p]
    const level = depthLevel(w.min)
    const warn = w.done && (level === 'change' || level === 'illegal')
    return (
      <Link
        to={linkTo(p)}
        className="flex flex-col gap-1 rounded-xl p-2.5 text-rodi-dark no-underline"
        style={{
          background: warn ? '#FFF1E8' : '#F4F4F2',
          outline: warn ? `2px solid ${LEVEL_STYLE[level].fill}` : w.highlight ? '2px solid #36373A' : 'none',
        }}
      >
        <span className="flex items-center justify-between text-[11px] font-bold tracking-wide text-[#5E5F63] uppercase">
          {t(`tireShort.${p}`)}
          {w.done && <Check size={14} strokeWidth={3} className="text-[#1B6B3A]" aria-label={t('scan.done')} />}
        </span>
        {w.done ? (
          w.min !== null ? (
            <>
              <span className="text-[22px] leading-tight font-extrabold">
                {formatMm(w.min)} <span className="text-[13px] font-semibold">mm</span>
              </span>
              <LevelChip mm={w.min} small />
            </>
          ) : (
            <>
              <span className="truncate text-[15px] leading-snug font-extrabold">
                {w.sizeLabel || 'OK'}
              </span>
              <span className="self-start rounded-md bg-[#E3F4EA] px-2 py-0.5 text-[11px] font-bold text-[#1B6B3A]">
                {t('scan.sidewallReadChip')}
              </span>
            </>
          )
        ) : (
          <span className="py-2 text-sm font-semibold text-[#5E5F63]">{t('scan.tapToScan')}</span>
        )}
      </Link>
    )
  }

  return (
    <section aria-label={t('scan.fourTyres')} className="grid grid-cols-[1fr_76px_1fr] items-center gap-2.5 rounded-2xl bg-white p-3.5">
      {card('FL')}
      <div aria-hidden="true" className="row-span-2 flex h-52 flex-col items-center justify-between rounded-[34px_34px_24px_24px] border-2 border-[#C9CACD] bg-[#F4F4F2] pt-7 pb-5">
        <div className="h-7 w-12 rounded-[12px_12px_4px_4px] bg-[#DDE3EA]" />
        <div className="h-5 w-12 rounded-[4px_4px_10px_10px] bg-[#DDE3EA]" />
      </div>
      {card('FR')}
      {card('RL')}
      {card('RR')}
    </section>
  )
}
