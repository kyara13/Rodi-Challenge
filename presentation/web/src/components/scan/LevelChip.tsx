import { useTranslation } from 'react-i18next'
import { depthLevel, LEVEL_STYLE, type DepthLevel } from '../../config/thresholds'

/** Estado según la escala de Rodi, siempre con texto además de color. */
export default function LevelChip({ mm, level, small }: { mm?: number | null; level?: DepthLevel; small?: boolean }) {
  const { t } = useTranslation()
  const l = level ?? depthLevel(mm)
  const s = LEVEL_STYLE[l]
  return (
    <span
      className={`inline-flex items-center rounded-lg font-extrabold ${small ? 'px-1.5 py-0.5 text-[11px]' : 'px-2.5 py-1 text-[13px]'}`}
      style={{ background: s.bg, color: s.fg }}
    >
      {t(`level.${l}`)}
    </span>
  )
}
