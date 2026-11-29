/**
 * Control por voz en la cámara del escaneo de ruedas (demo de accesibilidad manos libres).
 *
 * El mecánico tiene las manos ocupadas: mientras la cámara está abierta, la app escucha sola y
 * entiende tres órdenes — "foto", "repetir" y "siguiente" — en los cinco idiomas de la app.
 * Usa el reconocedor nativo de Android (@capgo/capacitor-speech-recognition): sin API externa.
 * En el navegador no existe, así que ahí simplemente no se activa y todo funciona con toques.
 *
 * Limitación conocida: con mucho ruido de taller puede no oír la orden (ver README).
 */
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { SpeechRecognition } from '@capgo/capacitor-speech-recognition'
import i18n from '../i18n'
import { isSpeaking, setVoiceHooks } from './voice'

export type VoiceCommand = 'capture' | 'repeat' | 'next'

// Se aceptan las palabras de todos los idiomas: da igual en qué idioma esté la app
const WORDS: Record<VoiceCommand, string[]> = {
  capture: ['foto', 'fotografia', 'photo', 'dispara', 'captura', 'shoot', 'picture', 'cheese'],
  repeat: ['repetir', 'repite', 'repeteix', 'repete', 'repeat', 'again', 'otra vez', 'de nuevo', 'répète', 'répéter'],
  next: ['siguiente', 'seguent', 'suivant', 'seguinte', 'proximo', 'next', 'saltar', 'salta', 'skip'],
}

const LOCALES: Record<string, string> = { es: 'es-ES', ca: 'ca-ES', fr: 'fr-FR', pt: 'pt-PT', en: 'en-GB' }
const COOLDOWN_MS = 1500 // una orden por vez aunque el reconocedor repita la frase
const AFTER_VOICE_MS = 700 // no escuchar a la propia app mientras dice las instrucciones

/** Quita tildes y signos para comparar ("Répète" → "repete"). */
function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z\s]/g, ' ')
}

const NORMALIZED: [VoiceCommand, string][] = (Object.keys(WORDS) as VoiceCommand[]).flatMap((c) => WORDS[c].map((w) => [c, normalize(w)] as [VoiceCommand, string]))

/** Todas las órdenes que aparecen en el texto, en orden. */
function commandsIn(text: string): VoiceCommand[] {
  const t = ` ${normalize(text)} `
  const found: { at: number; cmd: VoiceCommand }[] = []
  for (const [cmd, w] of NORMALIZED) {
    let i = t.indexOf(` ${w} `)
    while (i >= 0) {
      found.push({ at: i, cmd })
      i = t.indexOf(` ${w} `, i + 1)
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.cmd)
}

export function voiceCommandsSupported() {
  return Capacitor.isNativePlatform()
}

/**
 * Empieza a escuchar. Llama a onCommand con cada orden nueva y a onListening(true/false)
 * cuando cambia el estado. Devuelve la función para parar (al cerrar la cámara).
 */
export async function startVoiceCommands(onCommand: (c: VoiceCommand) => void, onListening: (on: boolean) => void): Promise<() => void> {
  if (!voiceCommandsSupported()) return () => undefined

  const handles: PluginListenerHandle[] = []
  let stopped = false
  let lastText = ''
  let lastCount = 0
  let lastAt = 0
  let voiceUntil = 0

  const stop = () => {
    if (stopped) return
    stopped = true
    setVoiceHooks({})
    onListening(false)
    handles.forEach((h) => h.remove())
    SpeechRecognition.setPTTState({ held: false }).catch(() => undefined)
    SpeechRecognition.stop().catch(() => undefined)
  }

  try {
    const { available } = await SpeechRecognition.available()
    if (!available) return () => undefined
    const perm = await SpeechRecognition.requestPermissions()
    if (perm.speechRecognition !== 'granted') return () => undefined
    if (stopped) return stop

    handles.push(
      await SpeechRecognition.addListener('partialResults', (e) => {
        const text = e.matches?.[0] ?? ''
        if (!text || text === lastText) return
        // Si el texto no continúa el anterior, es una frase nueva: se cuenta desde cero
        const continues = lastText !== '' && normalize(text).startsWith(normalize(lastText).split(' ')[0] ?? '')
        const cmds = commandsIn(text)
        const before = continues ? lastCount : 0
        lastText = text
        lastCount = cmds.length
        const now = Date.now()
        if (isSpeaking()) voiceUntil = now + AFTER_VOICE_MS
        if (cmds.length > before && now - lastAt > COOLDOWN_MS && now > voiceUntil) {
          lastAt = now
          onCommand(cmds[cmds.length - 1])
        }
      }),
    )
    handles.push(
      await SpeechRecognition.addListener('listeningState', (e) => {
        // En modo continuo el reconocedor se reinicia solo entre frases: el indicador no parpadea
        if (e.state === 'started' && !stopped) {
          lastText = ''
          lastCount = 0
          onListening(true)
        }
      }),
    )

    const listen = async () => {
      await SpeechRecognition.setPTTState({ held: true, mute: true })
      await SpeechRecognition.start({
        language: LOCALES[(i18n.language || 'es').slice(0, 2)] ?? 'es-ES',
        partialResults: true,
        maxResults: 3,
        popup: false,
        continuousPTT: true, // sigue escuchando entre silencios mientras la cámara esté abierta
        muteRecognizerBeep: true,
      })
    }
    // Mientras la app habla, el micrófono se para (si no, Android no deja oír la voz) y luego vuelve
    let paused = false
    setVoiceHooks({
      before: async () => {
        if (stopped || paused) return
        paused = true
        await SpeechRecognition.setPTTState({ held: false }).catch(() => undefined)
        await SpeechRecognition.stop().catch(() => undefined)
      },
      after: () => {
        if (stopped || !paused) return
        paused = false
        window.setTimeout(() => {
          if (!stopped && !paused) listen().catch(() => undefined)
        }, AFTER_VOICE_MS)
      },
    })
    // Al abrir la cámara la app dice la primera instrucción: empezar a escuchar cuando acabe
    while (isSpeaking() && !stopped) await new Promise((r) => window.setTimeout(r, 200))
    if (stopped) return stop
    if (!paused) await listen()
    onListening(true)
  } catch {
    stop()
  }
  return stop
}
