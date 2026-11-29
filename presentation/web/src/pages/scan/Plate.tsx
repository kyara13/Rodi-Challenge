import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Camera, Loader2, LogIn, LogOut } from 'lucide-react'
import { api } from '../../api/client'
import type { Language, PlateState } from '../../api/types'
import CameraView from '../../components/CameraView'
import Notice, { makeNotice, type NoticeData } from '../../components/scan/Notice'
import ScanHeader from '../../components/scan/ScanHeader'
import { emptyDraft, useScan } from '../../store/scan'

const CLIENT_LANGUAGES: Language[] = ['fr', 'es', 'ca', 'pt', 'en']

const field = 'h-12 w-full rounded-xl border-[1.5px] border-[#C9CACD] bg-white px-3 text-base text-rodi-dark outline-none focus:border-rodi-dark'

const normPlate = (p: string) => p.replace(/[\s-]/g, '').toUpperCase()

/**
 * Paso 1: la cámara se abre sola para leer la matrícula.
 * Si no se lee (o el mecánico pulsa el lápiz), se escribe a mano.
 */
export default function Plate() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { draft, update, startClock } = useScan()
  const [camera, setCamera] = useState(() => !draft.plate)
  const [reading, setReading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<NoticeData | null>(null)
  const closeNotice = useCallback(() => setNotice(null), [])
  const plateInput = useRef<HTMLInputElement>(null)
  const clean = normPlate(draft.plate)
  const valid = clean.length >= 4
  const [plateState, setPlateState] = useState<PlateState | null>(null)
  const plateStateForRef = useRef<string | null>(null)
  const vehiclePlateRef = useRef<string>(clean)
  const touchedRef = useRef({ brand: false, model: false, clientName: false })
  const [forceEntry, setForceEntry] = useState(false)

  // ¿Coche nuevo, que vuelve otro día o que está ahora en el taller? (decide entrada o salida)
  useEffect(() => {
    setPlateState(null)
    plateStateForRef.current = null
    setForceEntry(false)
    if (clean.length < 4) return
    let cancelled = false
    const id = window.setTimeout(() => {
      api
        .plateState(clean)
        .then((ps) => {
          if (cancelled) return
          plateStateForRef.current = clean
          setPlateState(ps)
        })
        .catch(() => {
          if (cancelled) return
          plateStateForRef.current = clean
          setPlateState(null)
        })
    }, 300)
    return () => {
      cancelled = true
      window.clearTimeout(id)
    }
  }, [clean])

  const goesToExit = plateState?.next_step === 'exit' && !forceEntry
  const since = plateState?.active_since ? new Date(plateState.active_since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : ''

  function onManualPlateChange(raw: string) {
    const val = raw.toUpperCase()
    const nextClean = normPlate(val)
    if (nextClean === '' && vehiclePlateRef.current !== '') {
      const fresh = emptyDraft()
      vehiclePlateRef.current = ''
      touchedRef.current = { brand: false, model: false, clientName: false }
      update({
        plate: '',
        brand: '',
        model: '',
        color: '',
        clientName: '',
        clientPhone: '',
        tires: fresh.tires,
        damages: [],
        videoNotes: [],
        mechanicNotes: '',
        entryId: null,
        activeSince: null,
        startedAt: null,
      })
      return
    }
    update({ plate: val })
  }

  async function next() {
    if (!valid || submitting || reading) return
    startClock()

    let resolved = plateStateForRef.current === clean ? plateState : null
    if (plateStateForRef.current !== clean) {
      setSubmitting(true)
      try {
        resolved = await api.plateState(clean)
        plateStateForRef.current = clean
        setPlateState(resolved)
      } catch {
        resolved = null
        plateStateForRef.current = clean
      } finally {
        setSubmitting(false)
      }
    }

    const switchedCar = Boolean(vehiclePlateRef.current && vehiclePlateRef.current !== clean)
    const fresh = switchedCar ? emptyDraft() : null
    vehiclePlateRef.current = clean

    const nextBrand = (switchedCar && !touchedRef.current.brand ? '' : draft.brand) || resolved?.brand || ''
    const nextModel = (switchedCar && !touchedRef.current.model ? '' : draft.model) || resolved?.model || ''
    const nextClient = (switchedCar && !touchedRef.current.clientName ? '' : draft.clientName) || resolved?.client_name || ''
    const resetPatch = fresh
      ? {
          color: '',
          clientPhone: '',
          tires: fresh.tires,
          damages: [],
          videoNotes: [],
          mechanicNotes: '',
          startedAt: Date.now(),
        }
      : {}

    const isExit = resolved?.next_step === 'exit' && !forceEntry
    if (isExit && resolved) {
      update({
        ...resetPatch,
        kind: 'exit',
        entryId: resolved.active_entry_id,
        activeSince: resolved.active_since,
        brand: nextBrand,
        model: nextModel,
        clientName: nextClient,
      })
      navigate('/scan/video')
    } else {
      update({
        ...resetPatch,
        kind: 'entry',
        entryId: null,
        activeSince: null,
        brand: nextBrand,
        model: nextModel,
        clientName: nextClient,
      })
      navigate('/scan/tires')
    }
  }

  useEffect(() => {
    if (!camera && !draft.plate) plateInput.current?.focus()
  }, [camera, draft.plate])

  async function onPhoto(file: File) {
    setCamera(false)
    startClock()
    setReading(true)
    setNotice(null)
    try {
      const r = await api.analyzePlate(file)
      if (!r.plate) {
        setNotice(makeNotice('error', t('scan.plateNotRead')))
        return
      }
      const nextClean = normPlate(r.plate)
      const switchedCar = Boolean(vehiclePlateRef.current && vehiclePlateRef.current !== nextClean)
      vehiclePlateRef.current = nextClean
      if (switchedCar) {
        const fresh = emptyDraft()
        touchedRef.current = { brand: false, model: false, clientName: false }
        update({
          plate: r.plate,
          brand: r.brand || '',
          model: r.model || '',
          color: r.color ?? '',
          clientName: '',
          clientPhone: '',
          tires: fresh.tires,
          damages: [],
          videoNotes: [],
          mechanicNotes: '',
          entryId: null,
          activeSince: null,
          startedAt: Date.now(),
        })
      } else {
        update({
          plate: r.plate,
          brand: draft.brand || r.brand || '',
          model: draft.model || r.model || '',
          color: r.color ?? draft.color,
        })
      }
      setNotice(
        r.confidence >= 0.7
          ? makeNotice('success', t('scan.plateRead', { plate: r.plate }))
          : makeNotice('warning', t('scan.plateCheck', { plate: r.plate })),
      )
    } catch (e) {
      setNotice(makeNotice('error', `${t('scan.plateError')}: ${(e as Error).message}`))
    } finally {
      setReading(false)
    }
  }

  return (
    <div className="flex min-h-full flex-col gap-4">
      <ScanHeader back="/" step={goesToExit ? t('scan.exitStep', { n: 1 }) : t('scan.step', { n: 1 })} title={t('scan.plateTitle')} />
      <Notice notice={notice} onClose={closeNotice} />
      {reading && (
        <section role="status" className="flex items-center gap-3 rounded-2xl bg-[#E6EEFB] p-4 text-[#1F4E9C]">
          <Loader2 size={26} className="shrink-0 animate-spin" />
          <span className="flex flex-col">
            <strong className="text-base">{t('scan.readingPlate')}</strong>
            <span className="text-sm">{t('scan.readingPlateHelp')}</span>
          </span>
        </section>
      )}

      <button
        type="button"
        onClick={() => setCamera(true)}
        disabled={reading}
        className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-dark text-[17px] font-bold text-white disabled:opacity-70"
      >
        {reading ? <Loader2 size={22} className="animate-spin" /> : <Camera size={22} />}
        {reading ? t('scan.readingPlate') : draft.plate ? t('scan.scanPlateAgain') : t('scan.scanPlate')}
      </button>

      <label className="flex flex-col gap-1.5 text-sm font-bold">
        {t('scan.plateManual')}
        <input
          ref={plateInput}
          value={draft.plate}
          onChange={(e) => onManualPlateChange(e.target.value)}
          placeholder="1256 MNP"
          autoCapitalize="characters"
          autoComplete="off"
          className="h-16 rounded-xl border-[3px] border-rodi-dark bg-white px-4 text-center font-mono text-3xl font-extrabold tracking-[4px] text-rodi-dark uppercase outline-none"
        />
      </label>

      {plateState && (
        <section
          className={`flex items-start gap-3 rounded-2xl p-4 ${goesToExit ? 'bg-[#E3F4EA] text-[#1B6B3A]' : 'bg-[#E6EEFB] text-[#1F4E9C]'}`}
        >
          {goesToExit ? <LogOut size={24} className="shrink-0" /> : <LogIn size={24} className="shrink-0" />}
          <span className="flex flex-1 flex-col gap-1 text-sm">
            <strong className="text-base">
              {goesToExit ? t('scan.inWorkshop', { since }) : plateState.known ? t('scan.returning') : t('scan.newCar')}
            </strong>
            <span>{goesToExit ? t('scan.goesToExit') : t('scan.goesToEntry')}</span>
            {plateState.next_step === 'exit' && (
              <button type="button" onClick={() => setForceEntry(!forceEntry)} className="self-start pt-1 font-bold underline">
                {forceEntry ? t('scan.doExitInstead') : t('scan.doEntryInstead')}
              </button>
            )}
          </span>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          {t('scan.brand')}
          <input
            className={field}
            value={draft.brand}
            onChange={(e) => {
              touchedRef.current.brand = true
              update({ brand: e.target.value })
            }}
            placeholder="Renault"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-bold">
          {t('scan.model')}
          <input
            className={field}
            value={draft.model}
            onChange={(e) => {
              touchedRef.current.model = true
              update({ model: e.target.value })
            }}
            placeholder="Clio"
          />
        </label>
      </div>

      <details className="rounded-xl bg-white p-3">
        <summary className="cursor-pointer text-sm font-bold">{t('scan.clientData')}</summary>
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            {t('scan.clientName')}
            <input
              className={field}
              value={draft.clientName}
              onChange={(e) => {
                touchedRef.current.clientName = true
                update({ clientName: e.target.value })
              }}
              autoComplete="off"
            />
          </label>
          <div className="grid grid-cols-[1fr_110px] gap-3">
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              {t('scan.clientPhone')}
              <input className={field} type="tel" inputMode="tel" value={draft.clientPhone} onChange={(e) => update({ clientPhone: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              {t('scan.clientLanguage')}
              <select className={field} value={draft.clientLanguage} onChange={(e) => update({ clientLanguage: e.target.value as Language })}>
                {CLIENT_LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-bold">
            {t('scan.mechanic')}
            <input
              className={field}
              value={draft.mechanic}
              onChange={(e) => {
                update({ mechanic: e.target.value })
                localStorage.setItem('mechanic', e.target.value)
              }}
            />
          </label>
        </div>
      </details>

      <button
        type="button"
        disabled={!valid || reading || submitting}
        onClick={() => void next()}
        className="mt-auto flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-yellow text-[17px] font-extrabold text-rodi-dark disabled:opacity-40"
      >
        {submitting ? <Loader2 size={20} className="animate-spin" /> : null}
        {goesToExit ? t('scan.nextVideo') : t('scan.nextTyres')}
        {!submitting && <ArrowRight size={20} strokeWidth={2.6} />}
      </button>

      {camera && (
        <CameraView
          mode="plate"
          title={t('scan.scanPlate')}
          subtitle={t('scan.step', { n: 1 })}
          onCapture={onPhoto}
          onClose={() => setCamera(false)}
          onManual={() => setCamera(false)}
        />
      )}
    </div>
  )
}
