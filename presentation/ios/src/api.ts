import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import type {
  ActiveCar,
  CarStatus,
  Damage,
  GrooveReading,
  Inspection,
  InspectionRow,
  PlateRead,
  PlateState,
  Sidewall,
  WearForecast,
  Zone,
} from './types'

const API_URL_STORAGE_KEY = 'rodi-ios-api-url'
const FALLBACK_API_URL = 'http://127.0.0.1:8000'

let cachedOverride = ''
let manualOverrideSet = false

function isIpv4(host: string): boolean {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return false
  return host.split('.').every((octet) => {
    const n = Number(octet)
    return n >= 0 && n <= 255
  })
}

function normalizeUrlInternal(raw: string, emptyFallback: string): string {
  let url = raw.trim().replace(/\/+$/, '')
  if (!url) return emptyFallback
  if (!/^https?:\/\//i.test(url)) {
    url = `http://${url}`
  }
  url = url.replace(/:\/\/localhost(?=[:/]|$)/i, '://127.0.0.1')

  // Never append :8000 to https:// URLs or URLs that already include a port or path.
  // Only append :8000 to bare IPv4 / local LAN hostnames without a port.
  if (/^http:\/\//i.test(url)) {
    const rest = url.replace(/^http:\/\//i, '')
    if (!rest.includes('/') && !/:\d+$/.test(rest)) {
      const isBareLanHost = isIpv4(rest) || /\.local$/i.test(rest) || !rest.includes('.')
      if (isBareLanHost) {
        url += ':8000'
      }
    }
  }
  return url
}

function detectAutoApiUrl(): string {
  const envUrl = (process.env.EXPO_PUBLIC_API_URL ?? '').trim()
  if (envUrl) {
    return normalizeUrlInternal(envUrl, FALLBACK_API_URL)
  }

  const hostUri = Constants.expoConfig?.hostUri ?? ''
  const host = hostUri.split(':')[0]?.trim() ?? ''
  if (host && isIpv4(host)) {
    return `http://${host}:8000`
  }

  return FALLBACK_API_URL
}

export function normalizeApiUrl(raw: string): string {
  return normalizeUrlInternal(raw, detectAutoApiUrl())
}

export function getApiUrl(): string {
  if (cachedOverride) {
    return normalizeApiUrl(cachedOverride)
  }
  return detectAutoApiUrl()
}

export async function initApiUrl(): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(API_URL_STORAGE_KEY)
    if (!manualOverrideSet && stored && stored.trim()) {
      cachedOverride = normalizeApiUrl(stored)
    }
  } catch {
    // Ignore storage read errors and fall back to auto-discovered URL
  }
  return getApiUrl()
}

export async function setApiUrlOverride(url: string): Promise<void> {
  manualOverrideSet = true
  const trimmed = url.trim()
  if (!trimmed) {
    cachedOverride = ''
    try {
      await AsyncStorage.removeItem(API_URL_STORAGE_KEY)
    } catch {
      // Ignore storage removal errors
    }
    return
  }

  const normalized = normalizeApiUrl(trimmed)
  cachedOverride = normalized
  try {
    await AsyncStorage.setItem(API_URL_STORAGE_KEY, normalized)
  } catch {
    // Ignore storage write errors
  }
}

export function mediaUrl(path?: string | null): string | null {
  if (!path) return null
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('file://') ||
    path.startsWith('data:') ||
    path.startsWith('blob:')
  ) {
    return path
  }
  const clean = path.startsWith('/') ? path : `/${path}`
  return `${getApiUrl()}${clean}`
}

interface RnUploadPart {
  uri: string
  name: string
  type: string
}

function inferImageUpload(uri: string): RnUploadPart {
  const clean = uri.split('?')[0].split('#')[0]
  const rawName = clean.split('/').pop() || ''
  const lower = rawName.toLowerCase()

  if (lower.endsWith('.png')) {
    return { uri, name: rawName || 'photo.png', type: 'image/png' }
  }
  if (lower.endsWith('.webp')) {
    return { uri, name: rawName || 'photo.webp', type: 'image/webp' }
  }
  if (lower.endsWith('.heic')) {
    return { uri, name: rawName || 'photo.heic', type: 'image/heic' }
  }
  if (lower.endsWith('.heif')) {
    return { uri, name: rawName || 'photo.heif', type: 'image/heif' }
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return { uri, name: rawName, type: 'image/jpeg' }
  }
  return { uri, name: rawName ? `${rawName}.jpg` : 'photo.jpg', type: 'image/jpeg' }
}

function inferVideoUpload(uri: string, fileName?: string, mimeType?: string): RnUploadPart {
  const clean = uri.split('?')[0].split('#')[0]
  const candidate = (fileName?.trim() || clean.split('/').pop() || '').trim()
  const lower = candidate.toLowerCase()
  const explicitMime = mimeType?.trim() || ''

  if (lower.endsWith('.mov')) {
    return { uri, name: candidate, type: explicitMime || 'video/quicktime' }
  }
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) {
    return { uri, name: candidate, type: explicitMime || 'video/mp4' }
  }
  if (lower.endsWith('.webm')) {
    return { uri, name: candidate, type: explicitMime || 'video/webm' }
  }
  if (explicitMime.toLowerCase().includes('quicktime') || explicitMime.toLowerCase().includes('mov')) {
    return {
      uri,
      name: candidate ? `${candidate}.mov` : 'video360.mov',
      type: 'video/quicktime',
    }
  }
  return {
    uri,
    name: candidate ? `${candidate}.mp4` : 'video360.mp4',
    type: explicitMime || 'video/mp4',
  }
}

async function request(
  pathOrUrl: string,
  init: RequestInit | undefined,
  timeoutMs: number,
  baseOverride?: string,
): Promise<{ res: Response; baseUsed: string }> {
  const baseUsed = baseOverride?.trim() ? normalizeApiUrl(baseOverride) : getApiUrl()
  const fullUrl = /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${baseUsed}${pathOrUrl}`
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(fullUrl, { ...init, signal: ctrl.signal })
    return { res, baseUsed }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      throw new Error('El servidor tarda demasiado en responder. Inténtalo otra vez.')
    }
    throw new Error(
      `Sin conexión con el servidor (${baseUsed}). Comprueba la Wi-Fi y que el backend esté encendido.`,
    )
  } finally {
    clearTimeout(timer)
  }
}

async function parseErrorDetail(res: Response, label: string): Promise<string> {
  try {
    const body = await res.json()
    const detail = (body as { detail?: unknown })?.detail
    if (typeof detail === 'string' && detail.trim()) return detail
    if (Array.isArray(detail)) {
      const msgs = detail
        .map((item) => (typeof item === 'object' && item && 'msg' in item ? String(item.msg) : ''))
        .filter(Boolean)
      if (msgs.length) return msgs.join('; ')
    }
  } catch {
    // Non-JSON error payload
  }
  return `${label} → ${res.status}`
}

async function checkJson<T>(
  result: { res: Response; baseUsed: string },
  label: string,
): Promise<T> {
  const { res, baseUsed } = result
  const contentType = res.headers.get('content-type') ?? ''
  if (res.ok && contentType.includes('text/html')) {
    throw new Error(
      `La dirección del servidor no apunta al backend (${baseUsed}). Revísala en Ajustes.`,
    )
  }
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res, label))
  }
  return (await res.json()) as T
}

async function checkText(
  result: { res: Response; baseUsed: string },
  label: string,
): Promise<string> {
  const { res } = result
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res, label))
  }
  return res.text()
}

async function postFilePart<T>(
  path: string,
  part: RnUploadPart,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const form = new FormData()
  // Do NOT manually set Content-Type so React Native fetch generates the multipart boundary.
  form.append('file', part as unknown as Blob)
  const result = await request(path, { method: 'POST', body: form }, timeoutMs)
  return checkJson<T>(result, label)
}

async function postJson<T>(
  path: string,
  body: unknown,
  timeoutMs: number,
  label: string,
): Promise<T> {
  const result = await request(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    timeoutMs,
  )
  return checkJson<T>(result, label)
}

function cleanPlate(plate: string): string {
  return plate.replace(/[\s-]/g, '').toUpperCase()
}

export const api = {
  async healthCheck(base?: string): Promise<Record<string, unknown>> {
    const result = await request('/health', undefined, 8000, base)
    return checkJson<Record<string, unknown>>(result, 'health')
  },

  analyzePlate(uri: string): Promise<PlateRead> {
    return postFilePart<PlateRead>('/analyze/plate', inferImageUpload(uri), 45000, 'plate')
  },

  analyzeSidewall(uri: string): Promise<Sidewall> {
    return postFilePart<Sidewall>('/analyze/sidewall', inferImageUpload(uri), 45000, 'sidewall')
  },

  async sidewallText(text: string): Promise<Sidewall> {
    const result = await request(
      `/analyze/sidewall-text?text=${encodeURIComponent(text)}`,
      { method: 'POST' },
      15000,
    )
    return checkJson<Sidewall>(result, 'sidewall-text')
  },

  analyzeGroove(zone: Zone, uri: string): Promise<GrooveReading> {
    return postFilePart<GrooveReading>(
      `/analyze/groove?zone=${encodeURIComponent(zone)}`,
      inferImageUpload(uri),
      30000,
      'groove',
    )
  },

  analyzeVideo(
    uri: string,
    fileName?: string,
    mimeType?: string,
  ): Promise<{
    plate: string | null
    vehicle: string | null
    color: string | null
    damages: Damage[]
    notes: string[]
    video: string | null
  }> {
    return postFilePart(
      '/analyze/video360',
      inferVideoUpload(uri, fileName, mimeType),
      360000,
      'video360',
    )
  },

  uploadPhoto(uri: string): Promise<{ frame: string }> {
    return postFilePart<{ frame: string }>('/analyze/photo', inferImageUpload(uri), 30000, 'photo')
  },

  evaluate(body: Inspection): Promise<Inspection> {
    return postJson<Inspection>('/inspections/evaluate', body, 20000, 'evaluate')
  },

  send(
    body: Inspection,
    sendReport = true,
  ): Promise<{ inspection: Inspection; status: Record<string, unknown> }> {
    const query = `?send_report=${sendReport ? 'true' : 'false'}`
    return postJson<{ inspection: Inspection; status: Record<string, unknown> }>(
      `/inspections${query}`,
      body,
      30000,
      'inspections',
    )
  },

  async emailPreview(body: Inspection): Promise<string> {
    const result = await request(
      '/inspections/email-preview',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      20000,
    )
    return checkText(result, 'email-preview')
  },

  async listInspections(plate?: string): Promise<InspectionRow[]> {
    const trimmed = plate?.trim()
    const query = trimmed ? `?plate=${encodeURIComponent(trimmed)}` : ''
    const result = await request(`/inspections${query}`, undefined, 15000)
    return checkJson<InspectionRow[]>(result, 'inspections')
  },

  async getInspection(id: string): Promise<Inspection> {
    const result = await request(`/inspections/${encodeURIComponent(id)}`, undefined, 15000)
    return checkJson<Inspection>(result, 'inspection')
  },

  async inspectionEmail(id: string): Promise<string> {
    const result = await request(`/inspections/${encodeURIComponent(id)}/email`, undefined, 15000)
    return checkText(result, 'inspection-email')
  },

  async activeCars(): Promise<ActiveCar[]> {
    const result = await request('/vehicles/active', undefined, 15000)
    return checkJson<ActiveCar[]>(result, 'active-cars')
  },

  async setCarStatus(entryId: string, status: CarStatus): Promise<void> {
    const result = await request(
      `/vehicles/entries/${encodeURIComponent(entryId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      },
      15000,
    )
    await checkJson<Record<string, unknown>>(result, 'car-status')
  },

  async plateState(plate: string): Promise<PlateState> {
    const p = encodeURIComponent(cleanPlate(plate))
    const result = await request(`/vehicles/${p}/state`, undefined, 10000)
    return checkJson<PlateState>(result, 'plate-state')
  },

  async wearForecast(plate: string, current?: Inspection): Promise<WearForecast[]> {
    const p = encodeURIComponent(cleanPlate(plate))
    if (current) {
      return postJson<WearForecast[]>(`/vehicles/${p}/wear`, current, 12000, 'wear-forecast')
    }
    const result = await request(`/vehicles/${p}/wear`, undefined, 12000)
    return checkJson<WearForecast[]>(result, 'wear-forecast')
  },
}
