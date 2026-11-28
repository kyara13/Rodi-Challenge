import { useCallback, useEffect, useRef, useState } from 'react'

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

interface Props {
  mode: CameraMode
  title: string
  subtitle?: string
  onCapture: (file: File) => void
  onClose: () => void
  onManual?: () => void
}

type Check = 'ok' | 'warn' | 'pending'

const HINTS: Record<CameraMode, string> = {
  plate: 'Encuadra la matrícula dentro del recuadro',
  tire: 'Mete la rueda entera dentro del círculo',
  tread: 'Mete la moneda de 1 € en el surco, dentro del círculo',
}

// Umbrales de calidad (ajustarlos probando en la sala)
const MIN_BRIGHTNESS = 70 // 0-255
const MIN_SHARPNESS = 6 // media del laplaciano en la miniatura

export default function CameraView({ mode, title, subtitle, onCapture, onClose, onManual }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const sampleCanvas = useRef<HTMLCanvasElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const [error, setError] = useState<string | null>(null)
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [light, setLight] = useState<Check>('pending')
  const [sharp, setSharp] = useState<Check>('pending')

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
  const capture = useCallback(() => {
    const video = videoRef.current
    if (!video || video.readyState < 2) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(new File([blob], `${mode}-${Date.now()}.jpg`, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.92,
    )
  }, [mode, onCapture])

  const onFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) onCapture(file)
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black font-sans text-white">
      {/* Vídeo en vivo */}
      <video ref={videoRef} playsInline muted className="absolute inset-0 h-full w-full object-cover" />

      {/* Recuadro guía según el modo */}
      {!error && <Overlay mode={mode} />}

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
          <span className="text-lg font-bold uppercase tracking-wide">{title}</span>
        </div>
      </header>

      {/* Instrucción */}
      {!error && (
        <div className="absolute inset-x-4 top-[88px] flex justify-center">
          <span className="rounded-2xl bg-black/65 px-4 py-2 text-center text-[15px] font-medium">{HINTS[mode]}</span>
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
            <Pill state={light} ok="Luz correcta" warn="Poca luz: enciende la linterna" />
            <Pill state={sharp} ok="Imagen nítida" warn="Imagen movida: mantén el móvil quieto" />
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
            className={`grid h-14 w-14 place-items-center rounded-full disabled:opacity-30 ${torchOn ? 'bg-rodi-yellow text-black' : 'bg-white/15'}`}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 3h8l-2 6v12h-4V9z" />
            </svg>
          </button>
        </div>
      </div>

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
