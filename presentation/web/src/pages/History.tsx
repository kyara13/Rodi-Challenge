import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, Loader2, LogIn, LogOut, RefreshCw, Search, X } from 'lucide-react'
import { api } from '../api/client'
import type { InspectionRow } from '../api/types'
import StatusChip from '../components/StatusChip'

const eur = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

/** Historial: cada coche con sus entradas y salidas, y el reporte de cada una. */
export default function History() {
  const { t, i18n } = useTranslation()
  const [rows, setRows] = useState<InspectionRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [report, setReport] = useState<{ id: string; title: string } | null>(null)

  const load = useCallback(() => {
    setError(null)
    setRows(null)
    api.listInspections().then(setRows).catch((e: Error) => setError(e.message))
  }, [])
  useEffect(load, [load])

  // Agrupar por matrícula, con la visita más reciente primero
  const cars = useMemo(() => {
    const q = query.replace(/[\s-]/g, '').toUpperCase()
    const map = new Map<string, InspectionRow[]>()
    for (const r of rows ?? []) {
      if (q && !r.plate.includes(q) && !`${r.brand ?? ''} ${r.model ?? ''} ${r.client_name ?? ''}`.toUpperCase().includes(q)) continue
      map.set(r.plate, [...(map.get(r.plate) ?? []), r])
    }
    return [...map.entries()]
  }, [rows, query])

  const date = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const clock = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null)

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-extrabold">{t('history.title')}</h1>
        <button type="button" onClick={load} aria-label={t('home.refresh')} className="p-2">
          <RefreshCw size={20} />
        </button>
      </div>

      <label className="flex h-12 items-center gap-2 rounded-xl border-[1.5px] border-[#C9CACD] bg-white px-3">
        <Search size={18} className="text-[#5E5F63]" />
        <span className="sr-only">{t('history.search')}</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('history.search')}
          className="min-w-0 flex-1 bg-transparent text-base outline-none"
        />
      </label>

      {rows === null && !error && <Loader2 className="animate-spin" />}
      {error && <p role="alert" className="rounded-xl bg-[#FDE2E2] p-3 text-sm text-[#A11D1D]">{t('history.error')} ({error})</p>}
      {rows && cars.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-[#5E5F63]">{t('history.empty')}</p>}

      {cars.map(([plate, visits]) => {
        const entry = visits.find((v) => v.kind === 'entry')
        return (
          <article key={plate} className="flex flex-col rounded-2xl bg-white">
            <header className="flex items-center gap-3 border-b border-[#EDEDEA] p-3.5">
              <span className="rounded border-[1.5px] border-rodi-dark px-1.5 py-0.5 font-mono text-sm font-bold tracking-wider">{plate}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <strong className="truncate">{[visits[0].brand, visits[0].model].filter(Boolean).join(' ') || plate}</strong>
                {visits[0].client_name && <span className="truncate text-xs text-[#5E5F63]">{visits[0].client_name}</span>}
              </span>
              {entry?.status && <StatusChip status={entry.status} />}
            </header>
            <ol className="flex flex-col">
              {visits.map((v) => (
                <li key={v.id} className="flex items-start gap-3 border-b border-[#EDEDEA] px-3.5 py-3 last:border-0">
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${v.kind === 'entry' ? 'bg-[#E6EEFB] text-[#1F4E9C]' : 'bg-[#E3F4EA] text-[#1B6B3A]'}`}>
                    {v.kind === 'entry' ? <LogIn size={16} /> : <LogOut size={16} />}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-[13px]">
                    <strong className="text-[15px]">{t(`scan.kind_${v.kind}`)} · {date(v.created_at)}</strong>
                    <span className="text-[#3F4044]">
                      {[
                        v.kind === 'entry' && v.tires_replace ? t('home.tiresToChange', { count: v.tires_replace }) : null,
                        t('scan.damagesFound', { count: v.damages }),
                        v.kind === 'entry' && v.total_eur ? eur(v.total_eur) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    <span className="text-[#5E5F63]">
                      {[v.mechanic, clock(v.duration_seconds) && `${clock(v.duration_seconds)} min`, v.report_sent ? t('history.emailSent') : null]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReport({ id: v.id, title: `${plate} · ${t(`scan.kind_${v.kind}`)}` })}
                    className="flex h-10 shrink-0 items-center gap-1 rounded-lg border border-[#C9CACD] px-2.5 text-[13px] font-bold"
                  >
                    <FileText size={16} /> {t('history.report')}
                  </button>
                </li>
              ))}
            </ol>
          </article>
        )
      })}

      {report && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white pb-[env(safe-area-inset-bottom)]"
          role="dialog"
          aria-modal="true"
          aria-label={report.title}
        >
          <div className="flex shrink-0 items-center gap-3 bg-rodi-dark px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white">
            <button
              type="button"
              onClick={() => setReport(null)}
              aria-label={t('common.close')}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10"
            >
              <X size={22} />
            </button>
            <strong className="truncate">{report.title}</strong>
          </div>
          <iframe title={report.title} src={api.emailPreviewUrl(report.id)} className="w-full flex-1 border-0" />
        </div>
      )}
    </section>
  )
}
