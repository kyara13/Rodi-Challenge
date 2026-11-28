import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, Timer } from 'lucide-react'
import { useScan } from '../../store/scan'

interface Props {
  back: string
  step: string
  title: string
  onBack?: () => void // p. ej. al terminar: volver al inicio con el borrador limpio
}

/** Cabecera oscura de cada paso: volver, paso y matrícula, título y cronómetro (objetivo < 3 min). */
export default function ScanHeader({ back, step, title, onBack }: Props) {
  const { t } = useTranslation()
  const { draft } = useScan()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const seconds = draft.startedAt ? Math.max(0, Math.round((now - draft.startedAt) / 1000)) : 0
  const late = seconds > 180
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

  return (
    <header className="sticky top-0 z-10 -mx-4 -mt-4 mb-4 flex items-center gap-3 bg-rodi-dark px-4 py-3 text-white">
      <Link to={back} onClick={onBack} aria-label={t('common.back')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10">
        <ChevronLeft size={24} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] text-white/75">
          {step}
          {draft.plate && <> · <strong className="text-white">{draft.plate.toUpperCase()}</strong></>}
        </span>
        <span className="truncate text-lg font-bold">{title}</span>
      </div>
      <span
        aria-label={t('scan.timer')}
        className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[15px] font-extrabold ${late ? 'bg-[#FDE2E2] text-[#A11D1D]' : 'bg-rodi-yellow text-rodi-dark'}`}
      >
        <Timer size={16} strokeWidth={2.6} />
        {clock}
      </span>
    </header>
  )
}
