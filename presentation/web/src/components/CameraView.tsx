import { useCallback, useEffect, useRef, useState } from 'react'
import { say } from '../lib/voice'
import { vibrate } from '../lib/feedback'

/**
 * Cámara en vivo con recuadro guía para Rodi Vision.
 *
 * - mode="plate": recuadro para la matrícula
 * - mode="tire":  círculo para meter la rueda entera + arco para el texto del flanco
 * - mode="tread": círculo para la moneda de 1 € dentro del surco
 *
 * Funciona en Chrome (localhost o HTTPS) y dentro de la app Android (Capacitor).
 * Si no hay cámara o el usuario no da permiso, ofrece subir una foto de la galería.
 */

export type CameraMode = 'plate' | 'tire' | 'tread'

/** Ráfaga: varias fotos seguidas sin cerrar la cámara (p. ej. flanco + 3 ranuras). */
export interface CameraStep {
  id: string
  mode: CameraMode
  title: string
  voice?: string // frase que se dice al llegar a este paso (lib/voice.ts)
}
export type StepState = 'busy' | 'ok' | 'warn' | 'error'

interface Props {
  mode: CameraMode
  title: string
  subtitle?: string
  onCapture?: (file: File) => void
  onClose: () => void
  onManual?: () => void
  steps?: CameraStep[]
  stepStatus?: Record<string, StepState | undefined> // resultado de cada foto (se analiza en segundo plano)
  stepNote?: Record<string, string | undefined> // p. ej. "2,3 mm"
  onStepCapture?: (file: File, step: CameraStep, index: number) => void
}

const MAX_SIDE = 1600 // fotos más ligeras: se envían antes y la cámara no se queda pillada

type Check = 'ok' | 'warn' | 'pending'

const HINTS: Record<CameraMode, string> = {
  plate: 'Encuadra la matrícula dentro del recuadro',
  tire: 'Mete la rueda entera dentro del círculo',
  tread: 'Mete la moneda de 1 € en el surco, dentro del círculo',
}

// Umbrales de calidad (ajustarlos probando en la sala)
const MIN_BRIGHTNESS = 70 // 0-255
const MIN_SHARPNESS = 6 // media del laplaciano en la miniatura

export default function CameraView({ mode, title, subtitle, onCapture, onClose, onManual, steps, stepStatus, stepNote, onStepCapture }: Props) {
  const [idx, setIdx] = useState(0)
  const step = steps?.[idx]
  const curMode: CameraMode = step?.mode ?? mode
  const curTitle = step?.title ?? title
  // Instrucción en voz alta al llegar a cada foto de la ráfaga
  useEffect(() => {
    if (step?.voice) say(step.voice)
  }, [step?.id])
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const sampleCanvas = useRef<HTMLCanvasElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const [error, setError] = useState<string | null>(null)
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [light, setLight] = useState<Check>('pending')
  const [sharp, setSharp] = useState<Check>('pending')
  const [flash, setFlash] = useState(false)
  const lastDarkBuzz = useRef(0)

  // Aviso de poca luz: una vibración corta al pasar a oscuro (como mucho cada 6 s)
  useEffect(() => {
    if (light === 'warn' && !torchOn && Date.now() - lastDarkBuzz.current > 6000) {
      lastDarkBuzz.current = Date.now()
      vibrate('warning')
    }
  }, [light, torchOn])

  // 1. Encender la cámara trasera
  useEffect(() => {
    let cancelled = false

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Este dispositivo no permite usar la cámara aquí.')
        return
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        })
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play()
        }
        const track = stream.getVideoTracks()[0]
        const caps = track.getCapabilities?.() as MediaTrackCapabilities & { torch?: boolean }
        setTorchAvailable(Boolean(caps?.torch))
      } catch (e) {
        const name = (e as DOMException).name
        setError(
          name === 'NotAllowedError'
            ? 'Necesitamos permiso para usar la cámara. Actívalo en los ajustes o sube una foto.'
            : 'No se ha podido abrir la cámara. Puedes subir una foto de la galería.',
        )
      }
    }

    start()
    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // 2. Comprobar luz y nitidez cada medio segundo con una miniatura
  useEffect(() => {
    const id = window.setInterval(() => {
      const video = videoRef.current
      if (!video || video.readyState < 2) return
      const w = 160
      const h = 120
      if (!sampleCanvas.current) sampleCanvas.current = document.createElement('canvas')
      const canvas = sampleCanvas.current
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return
      ctx.drawImage(video, 0, 0, w, h)
      const { data } = ctx.getImageData(0, 0, w, h)

      const gray = new Float32Array(w * h)
      let sum = 0
      for (let i = 0; i < w * h; i++) {
        const g = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
        gray[i] = g
        sum += g
      }
      const brightness = sum / (w * h)

      let lap = 0
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x
          lap += Math.abs(4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w])
        }
      }
      const sharpness = lap / ((w - 2) * (h - 2))

      setLight(brightness >= MIN_BRIGHTNESS ? 'ok' : 'warn')
      setSharp(sharpness >= MIN_SHARPNESS ? 'ok' : 'warn')
    }, 500)
    return () => window.clearInterval(id)
  }, [])

  // 3. Linterna (solo si el móvil la expone a la cámara)
  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const next = !torchOn
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      setTorchOn(next)
    } catch {
      setTorchAvailable(false)
    }
  }, [torchOn])

  // 4. Hacer la foto a resolución completa
  const capture = () => {
    const video = videoRef.current
    if (!video || video.readyState < 2) return
    vibrate('tap')
    setFlash(true)
    window.setTimeout(() => setFlash(false), 150)
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (blob) deliver(new File([blob], `${curMode}-${Date.now()}.jpg`, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.88,
    )
  }

  /** Entrega la foto: en ráfaga pasa sola a la siguiente; al acabar (o sin ráfaga) se cierra. */
  function deliver(file: File) {
    if (steps && step) {
      onStepCapture?.(file, step, idx)
      if (idx < steps.length - 1) setIdx(idx + 1)
      else onClose()
    } else {
      onCapture?.(file)
    }
  }

  function skipStep() {
    if (steps && idx < steps.length - 1) setIdx(idx + 1)
    else onClose()
  }

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) deliver(file)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black font-sans text-white">
      {/* Vídeo en vivo */}
      <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />

      {/* Recuadro guía según el modo */}
      {!error && <Overlay mode={curMode} />}

      {/* Cabecera */}
      <header className="absolute inset-x-0 top-0 flex items-center gap-3 p-4 pt-[max(16px,env(safe-area-inset-top))]">
        <button
          onClick={onClose}
          aria-label="Cerrar cámara"
          className="grid h-11 w-11 place-items-center rounded-full bg-black/55"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <div className="flex flex-1 flex-col">
          {subtitle && <span className="text-[13px] text-white/85">{subtitle}</span>}
          <span className="text-lg font-bold uppercase tracking-wide">{curTitle}</span>
        </div>
        {steps && (
          <button onClick={skipStep} className="h-10 rounded-full bg-black/55 px-3 text-sm font-bold">
            Saltar
          </button>
        )}
      </header>

      {/* Ráfaga: qué foto toca y cómo han salido las anteriores */}
      {steps && (
        <div className="absolute inset-x-3 top-[calc(max(16px,env(safe-area-inset-top))+60px)] flex justify-center gap-1.5" role="status">
          {steps.map((st, i) => {
            const state = stepStatus?.[st.id]
            const current = i === idx
            const color =
              state === 'ok' ? 'bg-[#2F9E44]' : state === 'warn' ? 'bg-[#E0A100]' : state === 'error' ? 'bg-[#C92A2A]' : current ? 'bg-rodi-yellow text-black' : 'bg-black/60'
            return (
              <span key={st.id} className={`flex min-w-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[12px] font-bold ${color}`}>
                {state === 'busy' && <span className="h-3 w-3 animate-spin rounded-full border-2 border-white border-t-transparent" />}
                {state === 'ok' && '✓'}
                {state === 'warn' && '!'}
                {state === 'error' && '✗'}
                <span className="truncate">{st.title}</span>
                {stepNote?.[st.id] && <span className="font-extrabold">{stepNote[st.id]}</span>}
              </span>
            )
          })}
        </div>
      )}

      {/* Instrucción */}
      {!error && (
        <div className={`absolute inset-x-4 flex justify-center ${steps ? 'top-[calc(max(16px,env(safe-area-inset-top))+104px)]' : 'top-[88px]'}`}>
          <span className="rounded-2xl bg-black/65 px-4 py-2 text-center text-[15px] font-medium">
            {steps ? `Foto ${idx + 1} de ${steps.length} · ` : ''}
            {HINTS[curMode]}
          </span>
        </div>
      )}

      {/* Error de cámara */}
      {error && (
        <div className="absolute inset-x-6 top-1/3 flex flex-col items-center gap-4 text-center">
          <p className="text-lg">{error}</p>
          <button
            onClick={() => fileInput.current?.click()}
            className="h-14 rounded-xl bg-rodi-yellow px-6 text-lg font-bold uppercase text-black"
          >
            Subir una foto
          </button>
        </div>
      )}

      {/* Comprobaciones en vivo + controles */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-5 px-4 pb-[max(28px,env(safe-area-inset-bottom))]">
        {!error && (
          <div role="status" className="flex flex-wrap justify-center gap-2">
            {!(light === 'warn' && !torchOn) && <Pill state={light} ok="Luz correcta" warn="Poca luz" />}
            <Pill state={sharp} ok="Imagen nítida" warn="Imagen movida: mantén el móvil quieto" />
          </div>
        )}

        {!error && light === 'warn' && !torchOn && (
          <div role="alert" className="flex items-center gap-2 rounded-2xl bg-rodi-yellow px-4 py-3 text-center text-[15px] font-bold text-black">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3h8l-2 6v12h-4V9z" />
            </svg>
            {torchAvailable ? 'Poca luz: toca la linterna (abajo a la derecha)' : 'Poca luz: acércate a una luz o usa la de la sala'}
          </div>
        )}

        <div className="flex items-center justify-center gap-9">
          <button
            onClick={onManual ?? (() => fileInput.current?.click())}
            aria-label={onManual ? 'Introducir el dato a mano' : 'Subir una foto de la galería'}
            className="grid h-14 w-14 place-items-center rounded-full bg-white/15"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {onManual ? <path d="M4 20h4L19 9l-4-4L4 16z" /> : <path d="M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5" />}
            </svg>
          </button>

          <button
            onClick={capture}
            disabled={Boolean(error)}
            aria-label="Hacer la foto"
            className="grid h-[82px] w-[82px] place-items-center rounded-full border-[5px] border-white disabled:opacity-40"
          >
            <span className="h-[62px] w-[62px] rounded-full bg-rodi-yellow" />
          </button>

          <button
            onClick={toggleTorch}
            disabled={!torchAvailable}
            aria-label={torchOn ? 'Apagar linterna' : 'Encender linterna'}
            aria-pressed={torchOn}
            className={`grid h-14 w-14 place-items-center rounded-full disabled:opacity-30 ${torchOn ? 'bg-rodi-yellow text-black' : light === 'warn' && torchAvailable ? 'animate-pulse bg-rodi-yellow text-black' : 'bg-white/15'}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3h8l-2 6v12h-4V9z" />
            </svg>
          </button>
        </div>
      </div>

      {/* Destello al hacer la foto */}
      {flash && <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-white/70" />}

      <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={onFilePicked} />
    </div>
  )
}

function Pill({ state, ok, warn }: { state: Check; ok: string; warn: string }) {
  if (state === 'pending') return null
  return (
    <span className="flex items-center gap-1.5 rounded-xl bg-black/65 px-2.5 py-1.5 text-xs font-semibold">
      <span className={`h-2 w-2 rounded-full ${state === 'ok' ? 'bg-green-400' : 'bg-amber-400'}`} />
      {state === 'ok' ? ok : warn}
    </span>
  )
}

/** Oscurece todo menos la zona guía, que queda transparente con borde amarillo */
function Overlay({ mode }: { mode: CameraMode }) {
  if (mode === 'plate') {
    return (
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className="h-[22vw] max-h-24 w-[72vw] max-w-sm rounded-xl border-[3px] border-rodi-yellow shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]" />
      </div>
    )
  }

  const size = mode === 'tire' ? 'min(82vw, 60vh)' : 'min(40vw, 30vh)'
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center">
      <div
        className="relative rounded-full border-[3px] border-rodi-yellow shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]"
        style={{ width: size, height: size }}
      >
        {mode === 'tire' && (
          <>
            {/* Arco grueso arriba: ahí debe quedar el texto del flanco */}
            <div className="absolute -top-2 left-1/2 h-[22%] w-[60%] -translate-x-1/2 rounded-t-full border-t-8 border-rodi-yellow" />
            <span className="absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-md bg-rodi-yellow px-2 py-1 text-xs font-bold uppercase tracking-wide text-black">
              Texto del lateral aquí
            </span>
          </>
        )}
      </div>
    </div>
  )
}
