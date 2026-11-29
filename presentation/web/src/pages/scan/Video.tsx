import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Camera, Loader2, Plus, Upload, Video as VideoIcon, X } from 'lucide-react'
import { api, mediaUrl } from '../../api/client'
import type { Damage } from '../../api/types'
import ScanHeader from '../../components/scan/ScanHeader'
import { vibrate } from '../../lib/feedback'
import { say, sayDamageCount } from '../../lib/voice'
import { useScan } from '../../store/scan'

const ZONES_LIST = ['front_bumper', 'rear_bumper', 'hood', 'roof', 'trunk', 'front_left_door', 'front_right_door', 'rear_left_door', 'rear_right_door', 'left_fender', 'right_fender', 'windshield', 'mirror', 'wheel_rim', 'other']

const SEVERITY_STYLE: Record<Damage['severity'], string> = {
  high: 'bg-[#FDE2E2] text-[#A11D1D]',
  medium: 'bg-[#FFE4D3] text-[#A63E00]',
  low: 'bg-[#EDEDEA] text-[#3F4044]',
}

/** Paso 3 (nivel 5): vídeo 360° alrededor del coche → daños que ya tiene, con foto y segundo del vídeo. */
export default function Video() {
  const { t } = useTranslation()
  const { draft, update, startClock } = useScan()
  const cameraInput = useRef<HTMLInputElement>(null)
  const galleryInput = useRef<HTMLInputElement>(null)
  const videoJobRef = useRef(0)
  const mountedRef = useRef(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      videoJobRef.current += 1
    }
  }, [])

  // Instrucción en voz alta al llegar a este paso, si aún no hay vídeo analizado
  useEffect(() => {
    if (!draft.damages.length) say('video_start')
  }, [])

  function cancelVideo() {
    videoJobRef.current += 1
    setBusy(false)
  }

  async function onVideo(file: File | undefined) {
    if (!file) return
    const jobId = ++videoJobRef.current
    startClock()
    setBusy(true)
    setError(null)
    say('video_busy')
    try {
      const r = await api.analyzeVideo(file)
      if (!mountedRef.current || videoJobRef.current !== jobId) return
      const manualDamages = draft.damages.filter((d) => d.video_second === null)
      const maxNum = Math.max(0, ...r.damages.map((d) => d.number))
      const mergedDamages = manualDamages.length
        ? [...r.damages, ...manualDamages.map((d, idx) => ({ ...d, number: maxNum + idx + 1 }))]
        : r.damages
      update({
        damages: mergedDamages,
        videoNotes: r.notes,
        brand: draft.brand || r.vehicle?.split(' ')[0] || '',
        model: draft.model || r.vehicle?.split(' ').slice(1).join(' ') || '',
      })
      vibrate(r.damages.length ? 'warning' : 'success')
      sayDamageCount(r.damages.length)
      const plate = (r.plate ?? '').replace(/[\s-]/g, '').toUpperCase()
      if (plate && draft.plate && plate !== draft.plate.replace(/[\s-]/g, '').toUpperCase()) {
        setError(t('scan.plateMismatch', { video: plate, typed: draft.plate }))
      }
    } catch (e) {
      if (!mountedRef.current || videoJobRef.current !== jobId) return
      vibrate('error')
      say('video_error')
      setError(`${t('scan.videoError')}: ${(e as Error).message}`)
    } finally {
      if (mountedRef.current && videoJobRef.current === jobId) {
        setBusy(false)
      }
    }
  }

  function setStatus(number: number, status: Damage['status']) {
    update({ damages: draft.damages.map((d) => (d.number === number ? { ...d, status } : d)) })
  }

  const visible = draft.damages.filter((d) => d.status !== 'discarded')
  const [adding, setAdding] = useState(false)
  const [mZone, setMZone] = useState(ZONES_LIST[0])
  const [mDesc, setMDesc] = useState('')
  const [mSev, setMSev] = useState<Damage['severity']>('medium')
  const photoInput = useRef<HTMLInputElement>(null)
  const [mPhoto, setMPhoto] = useState<string | null>(null)
  const [mPreview, setMPreview] = useState<string | null>(null)
  const [mUploading, setMUploading] = useState(false)
  const [mError, setMError] = useState<string | null>(null)

  /** Sube la foto del daño en cuanto se elige: el mecánico ve la miniatura al momento. */
  async function onPhoto(file: File | undefined) {
    if (!file) return
    if (mPreview) URL.revokeObjectURL(mPreview)
    setMPreview(URL.createObjectURL(file))
    setMPhoto(null)
    setMError(null)
    setMUploading(true)
    try {
      const r = await api.uploadPhoto(file)
      if (!mountedRef.current) return
      setMPhoto(r.frame || null)
      vibrate('success')
    } catch (e) {
      if (!mountedRef.current) return
      vibrate('error')
      setMError(`${t('scan.damagePhotoError')}: ${(e as Error).message}`)
    } finally {
      if (mountedRef.current) setMUploading(false)
    }
  }

  function clearPhoto() {
    if (mPreview) URL.revokeObjectURL(mPreview)
    setMPhoto(null)
    setMPreview(null)
    setMError(null)
    if (photoInput.current) photoInput.current.value = ''
  }

  /** Daño añadido a mano por el mecánico (aparte de los del vídeo). */
  function addManual() {
    const number = Math.max(0, ...draft.damages.map((d) => d.number)) + 1
    const cleanDesc = mDesc.replace(/\s+/g, ' ').trim()
    const dmg: Damage = {
      element: 'damage',
      number,
      zone: mZone,
      damage_type: 'other',
      description: cleanDesc || t('scan.manualDamage'),
      severity: mSev,
      video_second: null,
      frame: mPhoto,
      bbox: null,
      confidence: 1,
      status: 'confirmed',
    }
    update({ damages: [...draft.damages, dmg] })
    setMDesc('')
    clearPhoto()
    setAdding(false)
  }

  return (
    <div className="flex min-h-full flex-col gap-3">
      <ScanHeader
        back={draft.kind === 'exit' ? '/scan/plate' : '/scan/summary'}
        step={draft.kind === 'exit' ? t('scan.exitStep', { n: 2 }) : t('scan.step', { n: 3 })}
        title={draft.kind === 'exit' ? t('scan.videoExitTitle') : t('scan.videoTitle')}
      />
      {draft.kind === 'exit' && <p className="rounded-xl bg-[#E6EEFB] p-3 text-sm font-semibold text-[#1F4E9C]">{t('scan.exitHelp')}</p>}

      <p className="rounded-xl bg-white p-3 text-sm leading-snug text-[#3F4044]">{t('scan.videoHelp')}</p>

      <input
        ref={cameraInput}
        type="file"
        accept="video/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void onVideo(file)
        }}
      />
      <input
        ref={galleryInput}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          void onVideo(file)
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => cameraInput.current?.click()}
        className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-rodi-dark text-[17px] font-bold text-white disabled:opacity-70"
      >
        {busy ? <Loader2 className="animate-spin" size={22} /> : <VideoIcon size={22} />}
        {busy ? t('scan.analyzingVideo') : draft.damages.length ? t('scan.recordAgain') : t('scan.recordVideo', { defaultValue: 'Grabar vídeo 360°' })}
      </button>
      {busy ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-3">
          <p className="text-center text-sm text-[#5E5F63]">{t('scan.videoWait')}</p>
          <button
            type="button"
            onClick={cancelVideo}
            className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#C9CACD] px-4 text-sm font-bold text-rodi-dark"
          >
            <X size={16} /> {t('common.cancel', { defaultValue: 'Cancelar' })}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => galleryInput.current?.click()}
          className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-rodi-dark bg-white text-[15px] font-bold text-rodi-dark"
        >
          <Upload size={19} />
          {t('scan.uploadVideoGallery', { defaultValue: 'Subir vídeo de Fotos / Galería' })}
        </button>
      )}
      {error && <p role="alert" className="rounded-xl bg-[#FDE2E2] p-3 text-sm text-[#A11D1D]">{error}</p>}

      {draft.damages.length > 0 && (
        <section aria-label={t('scan.damageList')} className="flex flex-col gap-2.5">
          <h2 className="px-1 text-sm font-bold tracking-wide text-[#5E5F63] uppercase">
            {t('scan.damagesFound', { count: visible.length })}
          </h2>
          {draft.damages.map((d) => (
            <div key={d.number} className={`flex gap-3 rounded-2xl bg-white p-3 ${d.status === 'discarded' ? 'opacity-45' : ''}`}>
              <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#3C4A63]">
                {d.frame && <img src={mediaUrl(d.frame) ?? ''} alt="" className="h-full w-full object-cover" />}
                {d.frame && d.bbox && (
                  <div
                    className="absolute rounded-[50%] border-[3px] border-[#E03131]"
                    style={{ left: `${d.bbox.x * 100}%`, top: `${d.bbox.y * 100}%`, width: `${d.bbox.w * 100}%`, height: `${d.bbox.h * 100}%` }}
                  />
                )}
                {d.video_second !== null && (
                  <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[11px] font-semibold text-white">
                    {Math.floor(d.video_second / 60)}:{String(Math.round(d.video_second % 60)).padStart(2, '0')}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <strong className="text-[15px] leading-tight">
                  <span className="text-[#C92A2A]">{d.number}</span> {t(`zones.${d.zone}`, { defaultValue: d.zone })}
                </strong>
                <span className="text-[13px] text-[#3F4044]">{d.description}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${SEVERITY_STYLE[d.severity]}`}>{t(`severity.${d.severity}`)}</span>
                  {d.status === 'pending' && <span className="rounded-md bg-[#FFF4C2] px-1.5 py-0.5 text-[11px] font-bold text-[#7A5B00]">{t('scan.toVerify')}</span>}
                </span>
                <div className="mt-auto flex gap-1.5 pt-1">
                  {d.status === 'discarded' ? (
                    <button type="button" onClick={() => setStatus(d.number, 'pending')} className="h-9 rounded-lg border border-[#C9CACD] px-2.5 text-[13px] font-semibold">
                      {t('scan.restore')}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setStatus(d.number, 'confirmed')}
                        aria-pressed={d.status === 'confirmed'}
                        className={`h-9 rounded-lg px-2.5 text-[13px] font-bold ${d.status === 'confirmed' ? 'bg-[#1B6B3A] text-white' : 'bg-rodi-dark text-white'}`}
                      >
                        {d.status === 'confirmed' ? t('scan.confirmed') : t('scan.confirm')}
                      </button>
                      <button type="button" onClick={() => setStatus(d.number, 'discarded')} className="h-9 rounded-lg border border-[#C9CACD] px-2.5 text-[13px] font-semibold">
                        {t('scan.discard')}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {adding ? (
        <section className="flex flex-col gap-3 rounded-2xl bg-white p-4">
          <h2 className="text-sm font-bold tracking-wide text-[#5E5F63] uppercase">{t('scan.addDamage')}</h2>
          <label className="flex flex-col gap-1 text-sm font-bold">
            {t('scan.damageZone')}
            <select value={mZone} onChange={(e) => setMZone(e.target.value)} className="h-12 rounded-xl border-[1.5px] border-[#C9CACD] bg-white px-3 text-base font-normal">
              {ZONES_LIST.map((z) => <option key={z} value={z}>{t(`zones.${z}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-bold">
            {t('scan.damageDesc')}
            <input value={mDesc} onChange={(e) => setMDesc(e.target.value)} placeholder={t('scan.damageDescPh')} className="h-12 rounded-xl border-[1.5px] border-[#C9CACD] px-3 text-base font-normal" />
          </label>
          <div className="flex flex-col gap-1 text-sm font-bold">
            {t('scan.damagePhoto')}
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                void onPhoto(file)
              }}
            />
            {mPreview ? (
              <div className="flex items-center gap-3">
                <div className="relative h-20 w-24 shrink-0 overflow-hidden rounded-lg bg-[#3C4A63]">
                  <img src={mPreview} alt="" className="h-full w-full object-cover" />
                  {mUploading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Loader2 className="animate-spin text-white" size={22} />
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1.5">
                  {mUploading && <span className="text-[13px] font-normal text-[#5E5F63]">{t('scan.damagePhotoUploading')}</span>}
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => photoInput.current?.click()} className="h-9 rounded-lg border border-[#C9CACD] px-2.5 text-[13px] font-semibold">
                      {t('scan.damagePhotoChange')}
                    </button>
                    <button type="button" onClick={clearPhoto} aria-label={t('common.close')} className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C9CACD]">
                      <X size={16} />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => photoInput.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-[#C9CACD] font-semibold">
                <Camera size={18} /> {t('scan.damagePhotoAdd')}
              </button>
            )}
            {mError && <p role="alert" className="rounded-lg bg-[#FDE2E2] p-2 text-[13px] font-normal text-[#A11D1D]">{mError}</p>}
          </div>
          <div role="group" aria-label={t('scan.damageSeverity')} className="grid grid-cols-3 gap-1 rounded-xl bg-[#E8EAED] p-1">
            {(['low', 'medium', 'high'] as const).map((sv) => (
              <button key={sv} type="button" aria-pressed={mSev === sv} onClick={() => setMSev(sv)} className={`h-11 rounded-lg text-sm font-bold ${mSev === sv ? 'bg-rodi-dark text-white' : ''}`}>
                {t(`severity.${sv}`)}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={addManual} disabled={mUploading} className="h-12 flex-1 disabled:opacity-50 rounded-xl bg-rodi-dark font-bold text-white">{t('scan.addDamageConfirm')}</button>
            <button type="button" onClick={() => { clearPhoto(); setAdding(false) }} className="h-12 rounded-xl border border-[#C9CACD] px-4 font-semibold">{t('common.close')}</button>
          </div>
        </section>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="flex h-12 items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-rodi-dark bg-white font-bold">
          <Plus size={18} /> {t('scan.addDamage')}
        </button>
      )}

      <Link
        to="/scan/send"
        className={`mt-auto flex h-14 items-center justify-center gap-2 rounded-2xl text-[17px] font-extrabold ${busy ? 'pointer-events-none opacity-40' : ''} ${
          draft.damages.length ? 'bg-rodi-yellow text-rodi-dark' : 'border-[1.5px] border-rodi-dark bg-white text-rodi-dark'
        }`}
      >
        {draft.damages.length ? t('scan.nextSend') : t('scan.skipVideo')}
        <ArrowRight size={20} strokeWidth={2.6} />
      </Link>
    </div>
  )
}
