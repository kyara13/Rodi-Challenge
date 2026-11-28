import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import StatusBadge from '../components/StatusBadge'
import type { TireStatus } from '../api/types'
import mock from '../mocks/inspection.json'

export default function Report() {
  const { t } = useTranslation()
  const total = mock.quote.reduce((s, q) => s + q.quantity * q.unit_price_eur, 0)
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t('nav.report')} · {mock.plate}</h1>
      <div className="grid grid-cols-2 gap-3">
        {mock.tires.map((tire) => (
          <Link key={tire.position} to={`/tire/${tire.position}`} className="rounded-2xl bg-rodi-gray p-4">
            <p className="text-sm text-gray-500">{t(`tire.${tire.position}`)}</p>
            <p className="my-1 text-2xl font-extrabold">{tire.tread?.min_depth_mm} mm</p>
            <StatusBadge status={tire.status as TireStatus} />
          </Link>
        ))}
      </div>
      <div className="rounded-2xl border border-gray-200 p-4">
        <p className="text-xs text-gray-500">{t('common.estimated')}</p>
        <p className="text-xl font-extrabold">{t('common.total')}: {total.toFixed(2)} €</p>
      </div>
      {/* TODO: líneas de presupuesto, firma (signature_pad), QR (qrcode.react), exportar PDF */}
    </section>
  )
}
