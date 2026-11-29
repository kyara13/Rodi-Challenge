import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Camera, Loader2, LogOut, Mail, RefreshCw, X } from 'lucide-react'
import { api } from '../api/client'
import type { ActiveCar, CarStatus } from '../api/types'
import StatusChip from '../components/StatusChip'
import WorkshopCard from '../components/WorkshopCard'
import { vibrate } from '../lib/feedback'
import { useScan } from '../store/scan'

const STATUSES: CarStatus[] = ['registered', 'in_progress', 'delivered']

/**
 * Inicio del mecánico: escanear un coche nuevo y los coches del taller con su estado.
 * La entrada y la salida se hacen en momentos (o días) distintos: desde aquí se hace el 360° de salida.
 */
export default function Home() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { draft, reset, update } = useScan()
  const [cars, setCars] = useState<ActiveCar[] | null>(null)
  const [carsError, setCarsError] = useState<string | null>(null)
  const [open, setOpen] = useState<ActiveCar | null>(null)
  const [saving, setSaving] = useState(false)
  const inProgress = draft.plate.trim().length > 0
  const hour = new Date().getHours()
  const greeting = hour < 14 ? t('home.morning') : hour < 21 ? t('home.afternoon') : t('home.evening')
  const today = new Date().toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'short' })

  const load = useCallback(() => {
    // El aviso de conexión se queda hasta que haya respuesta (así no parpadea en cada reintento)
    api.activeCars().then((c) => {
      setCars(c)
      setCarsError(null)
    }).catch((e: Error) => {
      setCars(null)
      setCarsError(e.message)
    })
  }, [])

  useEffect(load, [load])

  // Sin conexión (p. ej. se ha desconectado el cable un momento): reintentar sola cada 4 s
  // y al volver a la app, para que el mecánico no tenga que hacer nada
  useEffect(() => {
    if (!carsError) return
    const id = window.setInterval(load, 4000)
    const onVisible = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [carsError, load])

  function startEntry() {
    reset()
    update({ kind: 'entry' })
    navigate('/scan/plate')
  }

  function startExit(car?: ActiveCar) {
    reset()
    update({ kind: 'exit', plate: car?.plate ?? '', brand: car?.brand ?? '', model: car?.model ?? '', entryId: car?.entry_id ?? null, clientName: car?.client_name ?? '', activeSince: car?.entry_at ?? null })
    navigate(car ? '/scan/video' : '/scan/plate')
  }

  async function changeStatus(car: ActiveCar, status: CarStatus) {
    setSaving(true)
    try {
      await api.setStatus(car.entry_id, status)
      vibrate('success')
      setCars((list) => list?.map((c) => (c.entry_id === car.entry_id ? { ...c, status } : c)) ?? null)
      setOpen({ ...car, status })
    } catch (e) {
      vibrate('error')
      setCarsError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  return (
    <section className="flex flex-col gap-5">
      <div className="-mx-4 -mt-4 flex flex-col gap-1 bg-rodi-dark px-5 pt-2 pb-6 text-white">
        <span className="text-sm text-white/75 first-letter:uppercase">{t('home.role')} · {today}</span>
        <h1 className="text-[26px] leading-tight font-bold">
          {greeting}
          {draft.mechanic ? `, ${draft.mechanic}` : ''}
        </h1>
      </div>

      {inProgress && (
        <Link to={draft.kind === 'exit' ? '/scan/video' : '/scan/tires'} className="flex items-center justify-between rounded-2xl border-2 border-rodi-dark bg-white p-4 text-rodi-dark">
          <span className="flex flex-col">
            <strong>{t('home.continue')}</strong>
            <span className="font-mono text-sm tracking-widest">{draft.plate} · {t(`scan.kind_${draft.kind}`)}</span>
          </span>
          <span className="text-sm font-bold underline">{t('home.open')}</span>
        </Link>
      )}

      <button
        type="button"
        onClick={startEntry}
        className="flex items-center gap-4 rounded-2xl bg-rodi-yellow p-5 text-left text-rodi-dark shadow-[0_2px_0_#D4B300]"
      >
        <span className="flex shrink-0 items-center justify-center rounded-xl bg-rodi-dark p-3">
          <Camera size={28} className="text-rodi-yellow" />
        </span>
        <span className="flex flex-col">
          <span className="text-xl font-extrabold">{t('home.scanCar')}</span>
          <span className="text-sm font-medium">{t('home.scanCarSubAuto')}</span>
        </span>
      </button>


      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[17px] font-bold">{t('home.cars')}</h2>
          <button type="button" onClick={load} aria-label={t('home.refresh')} className="p-2">
            <RefreshCw size={18} />
          </button>
        </div>
        {cars === null && !carsError && <Loader2 className="animate-spin" />}
        {carsError && (
          <p className="flex items-start gap-2 rounded-xl bg-[#FFF4C2] p-3 text-sm text-[#7A5B00]">
            <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" />
            <span>
              {t('home.connecting')}
              {/* El detalle técnico solo con las opciones de desarrollador activadas (Ajustes → 7 toques en Versión) */}
              {localStorage.getItem('rodi-dev') === '1' && <span className="mt-1 block text-xs opacity-80">{carsError}</span>}
            </span>
          </p>
        )}
        {cars && cars.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-[#5E5F63]">{t('home.noCars')}</p>}
        {cars && cars.length > 0 && (
          <div className="flex flex-col rounded-xl bg-white">
            {cars.map((c) => (
              <button
                type="button"
                key={c.entry_id}
                onClick={() => setOpen(c)}
                className="flex items-center gap-3 border-b border-[#EDEDEA] px-3.5 py-3 text-left last:border-0"
              >
                <span className="rounded border-[1.5px] border-rodi-dark px-1.5 py-0.5 font-mono text-[13px] font-bold tracking-wider">{c.plate}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[15px] font-semibold">{[c.brand, c.model].filter(Boolean).join(' ') || c.plate}</span>
                  <span className="truncate text-xs text-[#5E5F63]">
                    {t('home.entryOn', { date: date(c.entry_at) })}
                    {c.tires_replace ? ` · ${t('home.tiresToChange', { count: c.tires_replace })}` : ''}
                  </span>
                </span>
                <StatusChip status={c.status} />
              </button>
            ))}
          </div>
        )}
      </section>

      <WorkshopCard />

      {open && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-label={open.plate} onClick={() => setOpen(null)}>
          <div className="flex w-full flex-col gap-4 rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between">
              <div className="flex flex-col">
                <span className="font-mono text-xl font-extrabold tracking-widest">{open.plate}</span>
                <span className="text-sm text-[#5E5F63]">{[open.brand, open.model].filter(Boolean).join(' ')} · {t('home.entryOn', { date: date(open.entry_at) })}</span>
                {open.exit_at && <span className="text-sm text-[#5E5F63]">{t('home.exitOn', { date: date(open.exit_at) })}</span>}
              </div>
              <button type="button" aria-label={t('common.close')} onClick={() => setOpen(null)} className="p-1">
                <X size={22} />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-bold">{t('home.status')}</span>
              <div role="group" aria-label={t('home.status')} className="grid grid-cols-3 gap-1 rounded-xl bg-[#E8EAED] p-1">
                {STATUSES.map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={saving}
                    aria-pressed={open.status === st}
                    onClick={() => changeStatus(open, st)}
                    className={`h-11 rounded-lg text-sm font-bold ${open.status === st ? 'bg-rodi-dark text-white' : 'text-rodi-dark'}`}
                  >
                    {t(`carStatus.${st}`)}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => startExit(open)}
              className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark"
            >
              <LogOut size={20} /> {open.exit_id ? t('home.redoExit') : t('home.doExit')}
            </button>
            <a
              href={api.emailPreviewUrl(open.entry_id)}
              target="_blank"
              rel="noreferrer"
              className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark font-bold text-rodi-dark"
            >
              <Mail size={18} /> {t('home.entryReport')}
            </a>
            {open.exit_id && (
              <a
                href={api.emailPreviewUrl(open.exit_id)}
                target="_blank"
                rel="noreferrer"
                className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark font-bold text-rodi-dark"
              >
                <Mail size={18} /> {t('home.exitReport')}
              </a>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
