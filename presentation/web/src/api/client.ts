import type {
  GrooveReading, Inspection, SaveResult, Sidewall, Tread, Video360Result, VehicleHistoryRow, Zone,
} from './types'
import type { ActiveCar, CarStatus, InspectionRow, PlateState, WearForecast, WorkshopDashboard } from './types'
import mockInspection from '../mocks/inspection.json'
import { getSettings } from '../lib/settings'

// VITE_API_URL en .env.local · se puede cambiar en Ajustes.
// Por USB (adb reverse) usar http://127.0.0.1:8000 y NO localhost: dentro de la app Android, Capacitor
// se queda las peticiones GET a "localhost" (es su propio servidor) y devuelve el index.html.
export const DEFAULT_API_URL = (import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:8000').replace(/\/$/, '')
const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true'

/** Normaliza lo que se escriba en Ajustes: "localhost:8000", "192.168.1.5:8000/", "http://localhost:8000"... */
export function normalizeApiUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '')
  if (!url) return DEFAULT_API_URL
  if (!/^https?:\/\//i.test(url)) url = `http://${url}` // sin http:// el navegador lo trata como ruta de la app
  url = url.replace(/:\/\/localhost(?=[:/]|$)/i, '://127.0.0.1') // ver el comentario de DEFAULT_API_URL
  if (!/:\d+$/.test(url.replace(/^https?:\/\//, '').split('/')[0])) url += ':8000'
  return url
}

export function apiUrl(): string {
  return normalizeApiUrl(getSettings().apiUrl)
}

/** Las fotos que devuelve el backend vienen como /media/...: aquí se convierten en URL completa. */
export function mediaUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return path.startsWith('http') || path.startsWith('blob:') ? path : `${apiUrl()}${path}`
}

/** fetch con mensajes que entiende el mecánico (sin wifi, servidor apagado, tarda demasiado...). */
async function request(input: string, init?: RequestInit, timeoutMs = 60000): Promise<Response> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: ctrl.signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw new Error('El servidor tarda demasiado en responder. Inténtalo otra vez.')
    throw new Error(`Sin conexión con el servidor (${apiUrl()}). Comprueba la wifi y que el backend esté encendido.`)
  } finally {
    window.clearTimeout(timer)
  }
}

async function check<T>(res: Response, path: string): Promise<T> {
  const type = res.headers.get('content-type') ?? ''
  if (res.ok && type.includes('text/html')) {
    // Respondió una página web en vez del backend: la dirección del servidor está mal
    throw new Error(`La dirección del servidor no es la del backend (${apiUrl()}). Revísala en Ajustes → Servidor.`)
  }
  if (!res.ok) {
    let detail = `${res.status}`
    try {
      const body = await res.json()
      detail = body.detail ?? detail
    } catch {
      /* respuesta sin JSON */
    }
    throw new Error(typeof detail === 'string' ? detail : `${path} → ${res.status}`)
  }
  return res.json()
}

async function postFile<T>(path: string, file: File, field = 'file', timeoutMs = 60000): Promise<T> {
  const form = new FormData()
  form.append(field, file)
  return check<T>(await request(`${apiUrl()}${path}`, { method: 'POST', body: form }, timeoutMs), path)
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await request(`${apiUrl()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return check<T>(res, path)
}

export interface PlateRead {
  plate: string | null
  brand: string | null
  model: string | null
  color: string | null
  confidence: number
}

export const api = {
  /** Foto de la matrícula → matrícula (+ marca, modelo y color si se ven) */
  analyzePlate: (file: File) => postFile<PlateRead>('/analyze/plate', file),
  /** Nivel 1: código escrito a mano → datos del neumático */
  sidewallText: async (text: string) =>
    check<Sidewall>(
      await request(`${apiUrl()}/analyze/sidewall-text?text=${encodeURIComponent(text)}`, { method: 'POST' }),
      'sidewall-text',
    ),
  /** Nivel 2: foto del flanco */
  // Modelo fuerte (más lento, más preciso): hasta 2 min
  analyzeSidewall: (file: File) => postFile<Sidewall>('/analyze/sidewall', file, 'file', 120000),
  /** Nivel 3: una foto o ráfaga corta (~0,8 s) de una ranura (moneda de 1 € en el surco) */
  analyzeGroove: async (zone: Zone, file: File, burstFrames?: File[]) => {
    const form = new FormData()
    form.append('file', file)
    burstFrames?.forEach((f) => form.append('frames', f))
    return check<GrooveReading>(
      await request(
        `${apiUrl()}/analyze/groove?zone=${zone}&use_vlm=${getSettings().allowAiDepth}`,
        { method: 'POST', body: form },
        120000,
      ),
      'groove',
    )
  },
  /** Nivel 3: 1-3 fotos de golpe */
  analyzeTread: async (files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append('files', f))
    return check<Tread>(await request(`${apiUrl()}/analyze/tread`, { method: 'POST', body: form }), 'tread')
  },
  /** Foto de un daño añadido a mano → URL /media/... */
  uploadPhoto: (file: File) => postFile<{ frame: string }>('/analyze/photo', file),
  /** Nivel 5: vídeo 360° (tarda 1-3 minutos) */
  analyzeVideo: (file: File) => postFile<Video360Result>('/analyze/video360', file, 'file', 6 * 60000),
  /** Nivel 4 sin guardar: estado, desgaste, km restantes y presupuesto con su porqué */
  evaluate: (inspection: Inspection) => postJson<Inspection>('/inspections/evaluate', inspection),
  /** Guarda en la base de datos y envía el reporte a recepción */
  send: (inspection: Inspection) => postJson<SaveResult>('/inspections', inspection),
  emailPreviewUrl: (id: string) => `${apiUrl()}/inspections/${id}/email`,
  /** El informe tal y como lo recibirá recepción (HTML), sin enviarlo */
  async emailPreview(inspection: Inspection): Promise<string> {
    const res = await request(`${apiUrl()}/inspections/email-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inspection),
    })
    if (!res.ok) throw new Error(`email-preview → ${res.status}`)
    return res.text()
  },

  async getInspection(id: string): Promise<Inspection> {
    if (USE_MOCKS) return mockInspection as Inspection
    return check<Inspection>(await request(`${apiUrl()}/inspections/${id}`), 'inspection')
  },

  /** Al escanear: ¿entrada (nuevo o vuelve otro día) o salida (está ahora en el taller)? */
  async plateState(plate: string): Promise<PlateState> {
    const p = plate.replace(/[\s-]/g, '').toUpperCase()
    return check<PlateState>(await request(`${apiUrl()}/vehicles/${encodeURIComponent(p)}/state`, undefined, 10000), 'plate-state')
  },
  /** Historial: entradas y salidas guardadas */
  async listInspections(plate?: string): Promise<InspectionRow[]> {
    const q = plate ? `?plate=${encodeURIComponent(plate)}` : ''
    return check<InspectionRow[]>(await request(`${apiUrl()}/inspections${q}`, undefined, 15000), 'inspections')
  },
  /** Coches en el taller con su estado (registrado / en proceso / entregado) */
  async activeCars(): Promise<ActiveCar[]> {
    return check<ActiveCar[]>(await request(`${apiUrl()}/vehicles/active`, undefined, 15000), 'active')
  },
  async setStatus(entryId: string, status: CarStatus): Promise<void> {
    const res = await request(`${apiUrl()}/vehicles/entries/${entryId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
    await check(res, 'status')
  },
  async health(): Promise<Record<string, unknown>> {
    return check(await request(`${apiUrl()}/health`, undefined, 8000), 'health')
  },

  /** Ritmo de desgaste real y cuándo llega cada rueda a 3 mm (historial en Tiger Data), con la inspección actual */
  async wearForecast(plate: string, inspection?: Inspection): Promise<WearForecast[]> {
    const p = encodeURIComponent(plate.replace(/[\s-]/g, '').toUpperCase())
    if (inspection) return postJson<WearForecast[]>(`/vehicles/${p}/wear`, inspection)
    return check<WearForecast[]>(await request(`${apiUrl()}/vehicles/${p}/wear`, undefined, 15000), 'wear')
  },
  /** Taller esta semana: coches, ruedas para cambiar, daños por día y clientes a los que avisar */
  async dashboard(): Promise<WorkshopDashboard> {
    return check<WorkshopDashboard>(await request(`${apiUrl()}/vehicles/dashboard`, undefined, 15000), 'dashboard')
  },

  async getHistory(): Promise<VehicleHistoryRow[]> {
    return check<VehicleHistoryRow[]>(await request(`${apiUrl()}/vehicles/history`), 'history')
  },
}
