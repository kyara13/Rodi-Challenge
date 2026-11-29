import { useTranslation } from 'react-i18next'
import { TrendingDown } from 'lucide-react'
import type { WearForecast } from '../../api/types'
import { DEPTH_NEW_MM } from '../../config/thresholds'

const COLORS: Record<string, string> = { FL: '#36373A', FR: '#5C6BC0', RL: '#00897B', RR: '#8E24AA' }
const W = 320
const H = 120
const LEFT = 22

/**
 * Historial del dibujo (Tiger Data): línea por rueda con las visitas, la proyección hasta 1,6 mm
 * y cuándo llegará cada una a 3 mm. Solo aparece si el coche ya vino antes.
 */
export default function WearForecastCard({ forecasts }: { forecasts: WearForecast[] }) {
  const { t, i18n } = useTranslation()
  const withHistory = forecasts.filter((f) => f.points.length >= 2)
  if (!withHistory.length) return null

  const time = (iso: string) => new Date(iso).getTime()
  const today = Date.now()
  const start = Math.min(...withHistory.map((f) => time(f.points[0].day)))
  const end = Math.max(today + 90 * 864e5, ...withHistory.map((f) => time(f.legal_date ?? f.replace_date ?? f.points[0].day)))
  const x = (ms: number) => LEFT + ((ms - start) / (end - start || 1)) * (W - LEFT)
  const y = (mm: number) => H * (1 - Math.min(Math.max(mm, 0), DEPTH_NEW_MM) / DEPTH_NEW_MM)
  const month = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { month: 'short', year: 'numeric' })
  const due = withHistory.filter((f) => f.replace_date).sort((a, b) => time(a.replace_date!) - time(b.replace_date!))

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-4">
      <h2 className="flex items-center gap-2 text-[15px] font-bold">
        <TrendingDown size={18} /> {t('wearForecast.title')}
      </h2>
      {due[0] && (
        <p className="rounded-xl bg-rodi-dark p-3 text-sm font-bold text-rodi-yellow">
          {time(due[0].replace_date!) <= today
            ? t('wearForecast.dueNow', { tire: t(`tire.${due[0].position}`) })
            : t('wearForecast.dueOn', { tire: t(`tire.${due[0].position}`), date: month(due[0].replace_date!) })}
        </p>
      )}
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="w-full" role="img" aria-label={t('wearForecast.title')}>
        {[
          [3, '#E8590C'],
          [1.6, '#C92A2A'],
        ].map(([mm, color]) => (
          <g key={mm}>
            <line x1={LEFT} x2={W} y1={y(mm as number)} y2={y(mm as number)} stroke={color as string} strokeDasharray="4 3" />
            <text x={LEFT - 3} y={y(mm as number) + 3} textAnchor="end" fontSize="8" fill={color as string}>{mm}</text>
          </g>
        ))}
        <line x1={x(today)} x2={x(today)} y1={0} y2={H} stroke="#9E9E9E" strokeDasharray="2 3" />
        <text x={x(today) + 3} y={9} fontSize="8" fill="#6F7076">{t('wearForecast.today')}</text>
        {withHistory.map((f) => {
          const last = f.points[f.points.length - 1]
          const target = f.legal_date ? [f.legal_date, 1.6] : f.replace_date ? [f.replace_date, 3] : null
          return (
            <g key={f.position}>
              {target && time(target[0] as string) > time(last.day) && (
                <line x1={x(time(last.day))} y1={y(last.min_mm)} x2={x(time(target[0] as string))} y2={y(target[1] as number)}
                      stroke={COLORS[f.position]} strokeWidth="1.5" strokeDasharray="5 4" opacity="0.7" />
              )}
              <polyline fill="none" stroke={COLORS[f.position]} strokeWidth="2"
                        points={f.points.map((p) => `${x(time(p.day))},${y(p.min_mm)}`).join(' ')} />
              {f.points.map((p) => (
                <circle key={p.day} cx={x(time(p.day))} cy={y(p.min_mm)} r="3" fill="#fff" stroke={COLORS[f.position]} strokeWidth="1.5" />
              ))}
            </g>
          )
        })}
      </svg>
      <div className="flex flex-col">
        {forecasts.map((f) => (
          <div key={f.position} className="flex items-center gap-2 border-b border-[#EDEDEA] py-2 text-[13px] last:border-0">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLORS[f.position] }} />
            <span className="w-24 shrink-0 font-bold">{t(`tire.${f.position}`)}</span>
            <span className="text-[#3F4044]">
              {f.replace_date
                ? `${t('wearForecast.reaches3', { date: month(f.replace_date) })}${f.replace_km ? ` · ≈ ${f.replace_km.toLocaleString('es-ES')} km` : ''}`
                : f.replaced_since
                  ? t('wearForecast.newTire', { date: new Date(f.replaced_since).toLocaleDateString(i18n.language) })
                  : t('wearForecast.noTrend')}
              {f.mm_per_month ? ` · ${f.mm_per_month.toFixed(2)} mm/${t('wearForecast.month')}` : ''}
            </span>
          </div>
        ))}
      </div>
      <p className="text-xs text-[#5E5F63]">
        {t('wearForecast.note')}
        {withHistory.some((f) => f.demo) && <strong> {t('wearForecast.demo')}</strong>}
      </p>
    </section>
  )
}
