import { useTranslation } from 'react-i18next'
import type { CarStatus } from '../api/types'

const STYLE: Record<CarStatus, string> = {
  registered: 'bg-[#E6EEFB] text-[#1F4E9C]',
  in_progress: 'bg-[#FFF4C2] text-[#7A5B00]',
  delivered: 'bg-[#E3F4EA] text-[#1B6B3A]',
  rejected: 'bg-[#EDEDEA] text-[#3F4044]',
}

export default function StatusChip({ status }: { status: CarStatus }) {
  const { t } = useTranslation()
  return <span className={`rounded-lg px-2 py-1 text-xs font-extrabold whitespace-nowrap ${STYLE[status]}`}>{t(`carStatus.${status}`)}</span>
}
