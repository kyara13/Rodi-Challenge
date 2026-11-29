/**
 * Voz del mecánico: frases grabadas una vez con ElevenLabs (scripts/make_voice.py) y guardadas en
 * public/voice/<idioma>/<clave>.mp3. Se reproducen en cola, una detrás de otra, así que el
 * resultado de una foto no corta la instrucción de la siguiente.
 *
 * En iPhone Safari / PWA, WebKit bloquea `new Audio().play()` dentro de callbacks asíncronos
 * (`await api.analyzeSidewall`, `onended`) salvo que se reutilice UN único `HTMLAudioElement`
 * desbloqueado durante el primer toque del usuario.
 */
import i18n from '../i18n'
import { getSettings } from './settings'

const VOICE_LANGS = ['es', 'ca', 'en'] // idiomas con frases generadas; el resto usa español
const MAX_QUEUE = 8 // espacio suficiente para depth_XX + tire_done + siguiente paso sin recortar frases

// WAV PCM silencioso de 1 muestra (46 bytes) para desbloquear sharedAudio en el primer toque en iOS Safari
const SILENT_WAV = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA=='

const sharedAudio: HTMLAudioElement | null = typeof Audio !== 'undefined' ? new Audio() : null
if (sharedAudio) {
  sharedAudio.preload = 'auto'
}

let queue: string[] = []
let playing = false
let unlocked = false
let playSeq = 0

function removeUnlockListeners() {
  if (typeof window === 'undefined') return
  window.removeEventListener('touchstart', unlockAudio, true)
  window.removeEventListener('touchend', unlockAudio, true)
  window.removeEventListener('click', unlockAudio, true)
}

function unlockAudio() {
  if (unlocked || !sharedAudio) {
    removeUnlockListeners()
    return
  }
  // Si este mismo toque ya disparó una locución real, dejar que esa reproducción desbloquee el elemento
  if (playing) return
  const seq = ++playSeq
  sharedAudio.onended = null
  sharedAudio.onerror = null
  sharedAudio.muted = true
  sharedAudio.src = SILENT_WAV
  sharedAudio
    .play()
    .then(() => {
      unlocked = true
      removeUnlockListeners()
      if (seq === playSeq && !playing) {
        sharedAudio.pause()
        sharedAudio.currentTime = 0
        sharedAudio.muted = false
      }
    })
    .catch(() => {
      if (seq === playSeq && !playing) {
        sharedAudio.muted = false
      }
    })
}

if (typeof window !== 'undefined') {
  window.addEventListener('touchstart', unlockAudio, { capture: true, passive: true })
  window.addEventListener('touchend', unlockAudio, { capture: true, passive: true })
  window.addEventListener('click', unlockAudio, { capture: true, passive: true })
}

function lang(): string {
  const l = (i18n.language || 'es').slice(0, 2)
  return VOICE_LANGS.includes(l) ? l : 'es'
}

function playNext() {
  if (!sharedAudio) {
    queue = []
    playing = false
    return
  }
  const key = queue.shift()
  if (!key) {
    playing = false
    sharedAudio.onended = null
    sharedAudio.onerror = null
    return
  }
  const seq = ++playSeq
  playing = true
  sharedAudio.muted = false
  sharedAudio.onended = () => {
    if (seq === playSeq) playNext()
  }
  sharedAudio.onerror = () => {
    if (seq === playSeq) playNext() // falta el fichero o no se puede reproducir: siguiente frase
  }
  sharedAudio.src = `${import.meta.env.BASE_URL}voice/${lang()}/${key}.mp3`
  sharedAudio
    .play()
    .then(() => {
      unlocked = true
      removeUnlockListeners()
    })
    .catch(() => {
      if (seq === playSeq) playNext()
    })
}

const REPEAT_MS = 1500 // la misma frase pedida dos veces seguidas (React StrictMode en desarrollo) suena una vez
let lastKey = ''
let lastAt = 0

/** Reproduce una o varias frases (claves de scripts/make_voice.py), en orden. */
export function say(...keys: string[]) {
  if (!getSettings().voice || !keys.length) return
  const now = Date.now()
  if (keys[0] === lastKey && now - lastAt < REPEAT_MS) return
  lastKey = keys[0]
  lastAt = now
  queue.push(...keys)
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE)
  if (!playing) playNext()
}

/** Para la voz y vacía la cola (al salir de la pantalla, por ejemplo). */
export function stopVoice() {
  ++playSeq
  queue = []
  playing = false
  if (sharedAudio) {
    sharedAudio.onended = null
    sharedAudio.onerror = null
    sharedAudio.pause()
    try {
      sharedAudio.currentTime = 0
    } catch {
      /* aún sin metadatos cargados */
    }
    sharedAudio.muted = false
  }
}

/** "cinco coma dos milímetros" (0,0 a 10,0 mm, redondeado a una décima). */
export function sayDepth(mm: number, ...after: string[]) {
  const tenths = Math.round(Math.min(10, Math.max(0, mm)) * 10)
  say(`depth_${tenths}`, ...after)
}

/** "No se han encontrado daños" / "Un daño encontrado" / "Tres daños encontrados" (hasta 20). */
export function sayDamageCount(n: number) {
  say(n <= 0 ? 'no_damages' : n === 1 ? 'damage_one' : `damages_${Math.min(n, 20)}`)
}
