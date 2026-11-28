import { useTranslation } from 'react-i18next'
import type { TireStatus } from '../api/types'

const STYLES: Record<TireStatus, string> = {
  ok: 'bg-status-ok',
  watch: 'bg-status-watch',
  replace: 'bg-status-replace',
}

export default function StatusBadge({ status }: { status: TireStatus }) {
  const { t } = useTranslation()
  return <span className={`rounded-full px-3 py-1 text-xs font-bold text-white ${STYLES[status]}`}>{t(`status.${status}`)}</span>
}
