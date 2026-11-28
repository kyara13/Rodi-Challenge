import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BarChart3, Phone } from 'lucide-react'
import { api } from '../api/client'
import type { WorkshopDashboard } from '../api/types'

/** El taller esta semana (Tiger Data): coches, ruedas para cambiar y clientes a los que avisar antes de los 3 mm. */
export default function WorkshopCard() {
  const { t, i18n } = useTranslation()
  const [data, setData] = useState<WorkshopDashboard | null>(null)

  useEffect(() => {
    api.dashboard().then(setData).catch(() => setData(null))
  }, [])

  if (!data) return null
  const today = new Date().toISOString().slice(0, 10)
  const day = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })

  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2 text-[17px] font-bold">
        <BarChart3 size={18} /> {t('workshop.title')}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex flex-col rounded-xl bg-white p-3.5">
          <span className="text-[26px] leading-none font-extrabold">{data.cars_this_week}</span>
          <span className="text-xs text-[#5E5F63]">{t('workshop.cars')}</span>
        </div>
        <div className="flex flex-col rounded-xl bg-white p-3.5">
          <span className="text-[26px] leading-none font-extrabold">{data.tires_to_change}</span>
          <span className="text-xs text-[#5E5F63]">{t('workshop.tiresToChange')}</span>
        </div>
      </div>
      <div className="flex flex-col rounded-xl bg-white px-3.5 py-1">
        <span className="flex items-center gap-1.5 py-2 text-sm font-bold">
          <Phone size={15} /> {t('workshop.toCall')}
        </span>
        {data.to_call.length === 0 && <span className="pb-3 text-sm text-[#5E5F63]">{t('workshop.nobody')}</span>}
        {data.to_call.map(([plate, position, date, demo]) => (
          <div key={`${plate}-${position}`} className="flex items-center gap-2 border-t border-[#EDEDEA] py-2.5 text-[13px]">
            <span className="rounded border-[1.5px] border-rodi-dark px-1.5 font-mono text-xs font-bold tracking-wider">{plate}</span>
            <span className="flex-1">{t(`tire.${position}`)}{demo ? ` · ${t('workshop.demo')}` : ''}</span>
            <span className={date <= today ? 'font-bold text-[#C92A2A]' : 'font-semibold'}>
              {date <= today ? t('workshop.overdue') : day(date)}
            </span>
          </div>
        ))}
      </div>
      <span className="text-[11px] text-[#5E5F63]">{data.backend}</span>
    </section>
  )
}
