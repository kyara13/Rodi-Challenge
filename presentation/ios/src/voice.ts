import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import * as Haptics from 'expo-haptics'
import { getApiUrl } from './api'
import type { Lang } from './types'

const VOICE_LANGS = new Set<string>(['es', 'ca', 'en'])
const MAX_QUEUE = 8
const REPEAT_MS = 1500
const CLIP_TIMEOUT_MS = 15000

let voiceEnabled = true
let voiceLangCode: 'es' | 'ca' | 'en' = 'es'

let queue: string[] = []
let playing = false
let playSeq = 0
let lastClip = ''
let lastAt = 0

let currentPlayer: AudioPlayer | null = null
let currentSubscription: { remove: () => void } | null = null
let safetyTimer: ReturnType<typeof setTimeout> | null = null

function applySilentSwitchAudioMode(): void {
  setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: 'mixWithOthers',
  }).catch(() => {})
}

function cleanupCurrentPlayer(): void {
  if (safetyTimer) {
    clearTimeout(safetyTimer)
    safetyTimer = null
  }
  if (currentSubscription) {
    try {
      currentSubscription.remove()
    } catch {
      // Ignore listener cleanup errors
    }
    currentSubscription = null
  }
  if (currentPlayer) {
    try {
      currentPlayer.pause()
    } catch {
      // Ignore pause errors
    }
    try {
      currentPlayer.remove()
    } catch {
      // Ignore player release errors
    }
    currentPlayer = null
  }
}

function advanceFrom(seq: number): void {
  if (seq !== playSeq) return
  ++playSeq
  cleanupCurrentPlayer()
  playNext()
}

function playNext(): void {
  if (!voiceEnabled) {
    queue = []
    playing = false
    cleanupCurrentPlayer()
    return
  }

  const clip = queue.shift()
  if (!clip) {
    playing = false
    cleanupCurrentPlayer()
    return
  }

  const seq = ++playSeq
  playing = true
  applySilentSwitchAudioMode()

  const uri = `${getApiUrl()}/voice/${voiceLangCode}/${clip}.mp3`
  try {
    const player = createAudioPlayer({ uri }, { updateInterval: 120 })
    currentPlayer = player
    currentSubscription = player.addListener('playbackStatusUpdate', (status) => {
      if (seq !== playSeq) return
      if (status.didJustFinish || status.error) {
        advanceFrom(seq)
      }
    })
    safetyTimer = setTimeout(() => {
      advanceFrom(seq)
    }, CLIP_TIMEOUT_MS)
    player.play()
  } catch {
    advanceFrom(seq)
  }
}

export function haptic(kind: 'tap' | 'success' | 'warning' | 'error'): void {
  try {
    if (kind === 'tap') {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})
    } else if (kind === 'success') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    } else if (kind === 'warning') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {})
    } else if (kind === 'error') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
    }
  } catch {
    // Ignore on devices/simulators without Taptic Engine
  }
}

export function configureVoice(opts: { enabled: boolean; lang: Lang }): void {
  voiceEnabled = opts.enabled
  voiceLangCode = VOICE_LANGS.has(opts.lang) ? (opts.lang as 'es' | 'ca' | 'en') : 'es'
  if (!voiceEnabled) {
    stopVoice()
  } else {
    applySilentSwitchAudioMode()
  }
}

export function say(...clips: string[]): void {
  const cleanClips = clips.filter(Boolean)
  if (!voiceEnabled || cleanClips.length === 0) return

  const now = Date.now()
  if (cleanClips[0] === lastClip && now - lastAt < REPEAT_MS) return
  lastClip = cleanClips[0]
  lastAt = now

  queue.push(...cleanClips)
  if (queue.length > MAX_QUEUE) {
    queue = queue.slice(-MAX_QUEUE)
  }
  if (!playing) {
    playNext()
  }
}

export function sayDepth(mm: number, ...extra: string[]): void {
  if (!Number.isFinite(mm)) {
    if (extra.length > 0) say(...extra)
    return
  }
  const tenths = Math.round(Math.min(10, Math.max(0, mm)) * 10)
  say(`depth_${tenths}`, ...extra)
}

export function sayDamageCount(n: number): void {
  const count = Math.round(n)
  say(count <= 0 ? 'no_damages' : count === 1 ? 'damage_one' : `damages_${Math.min(count, 20)}`)
}

export function stopVoice(): void {
  ++playSeq
  queue = []
  playing = false
  lastClip = ''
  lastAt = 0
  cleanupCurrentPlayer()
}
