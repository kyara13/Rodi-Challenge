import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2, X, XCircle } from 'lucide-react'
import { vibrate } from '../../lib/feedback'

export interface NoticeData {
  kind: 'success' | 'warning' | 'error'
  text: string
  id: number // cambia en cada aviso para que vuelva a vibrar aunque el texto se repita
}

const STYLE = {
  success: { box: 'bg-[#E3F4EA] text-[#1B6B3A]', Icon: CheckCircle2 },
  warning: { box: 'bg-[#FFF4C2] text-[#7A5B00]', Icon: AlertTriangle },
  error: { box: 'bg-[#FDE2E2] text-[#A11D1D]', Icon: XCircle },
}

/** Aviso del resultado de cada foto: color + icono + texto, y vibración distinta según el caso. */
export default function Notice({ notice, onClose }: { notice: NoticeData | null; onClose: () => void }) {
  useEffect(() => {
    if (!notice) return
    vibrate(notice.kind)
    if (notice.kind !== 'success') return
    const id = window.setTimeout(onClose, 3500)
    return () => window.clearTimeout(id)
  }, [notice, onClose])

  if (!notice) return null
  const { box, Icon } = STYLE[notice.kind]
  return (
    <div role={notice.kind === 'error' ? 'alert' : 'status'} className={`sticky top-[76px] z-10 flex items-start gap-2 rounded-xl p-3 text-sm font-semibold shadow-md ${box}`}>
      <Icon size={20} className="mt-px shrink-0" />
      <span className="flex-1">{notice.text}</span>
      <button type="button" aria-label="Cerrar aviso" onClick={onClose} className="-m-1 p-1">
        <X size={18} />
      </button>
    </div>
  )
}

let counter = 0
export const makeNotice = (kind: NoticeData['kind'], text: string): NoticeData => ({ kind, text, id: ++counter })
