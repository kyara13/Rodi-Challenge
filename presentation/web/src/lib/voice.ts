/**
 * Voz del mecánico: frases grabadas una vez con ElevenLabs (scripts/make_voice.py) y guardadas en
 * public/voice/<idioma>/<clave>.mp3. Se reproducen en cola, una detrás de otra, así que el
 * resultado de una foto no corta la instrucción de la siguiente.
 * Sin conexión y sin gastar créditos: son ficheros de la propia app. Si falta un fichero, se salta.
 */
import i18n from '../i18n'
import { getSettings } from './settings'

const VOICE_LANGS = ['es', 'ca', 'en'] // idiomas con frases generadas; el resto usa español
const MAX_QUEUE = 4 // si el mecánico va muy rápido, se descartan las frases más viejas

let queue: string[] = []
let current: HTMLAudioElement | null = null

function lang(): string {
  const l = (i18n.language || 'es').slice(0, 2)
  return VOICE_LANGS.includes(l) ? l : 'es'
}

function playNext() {
  const key = queue.shift()
  if (!key) {
    current = null
    return
  }
  const audio = new Audio(`${import.meta.env.BASE_URL}voice/${lang()}/${key}.mp3`)
  current = audio
  audio.onended = playNext
  audio.onerror = playNext // falta el fichero o no se puede reproducir: siguiente frase
  audio.play().catch(playNext) // el navegador puede bloquear el audio hasta el primer toque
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
  if (!current) playNext()
}

/** Para la voz y vacía la cola (al salir de la pantalla, por ejemplo). */
export function stopVoice() {
  queue = []
  current?.pause()
  current = null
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

/** ¿Está sonando ahora una frase de la app? (el control por voz no escucha mientras tanto) */
export function isSpeaking() {
  return current !== null
}
