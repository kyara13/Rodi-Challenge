import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Damage, GrooveReading, Inspection, Language, Sidewall, TirePosition, Zone } from '../api/types'
import { minDepth } from '../config/thresholds'
import { getSettings } from '../lib/settings'

/**
 * Borrador de la revisión que hace el mecánico, de la matrícula al envío.
 * Se guarda en localStorage: si se recarga la app o se cae la wifi, no se pierde nada.
 */

export const POSITIONS: TirePosition[] = ['FL', 'FR', 'RL', 'RR']
export const ZONES: Zone[] = ['inner', 'outer']
const ALL_ZONES: Zone[] = ['inner', 'center', 'outer']

export interface TireDraft {
  sidewall: Sidewall | null
  code: string // código escrito o leído: "205/55 R16 91V DOT 3423"
  grooves: Partial<Record<Zone, GrooveReading>>
}

/** Revisiones ya enviadas a recepción (lista del inicio). */
export interface SentItem {
  id: string | null
  plate: string
  car: string
  at: number
  headline: string
}

export interface ScanDraft {
  kind: 'entry' | 'exit'
  plate: string
  brand: string
  model: string
  color: string
  clientName: string
  clientPhone: string
  clientLanguage: Language
  mechanic: string
  startedAt: number | null // primera foto → cronómetro (< 3 min)
  tires: Record<TirePosition, TireDraft>
  damages: Damage[]
  videoNotes: string[]
  mechanicNotes: string
  entryId: string | null // en la salida: la entrada de este coche
  activeSince: string | null // en la salida: desde cuándo está en el taller
}

const emptyTire = (_pos?: TirePosition): TireDraft => ({ sidewall: null, code: '', grooves: {} })

export const emptyDraft = (): ScanDraft => ({
  kind: 'entry',
  plate: '',
  brand: '',
  model: '',
  color: '',
  clientName: '',
  clientPhone: '',
  clientLanguage: 'es',
  mechanic: localStorage.getItem('mechanic') ?? '',
  startedAt: null,
  tires: { FL: emptyTire('FL'), FR: emptyTire('FR'), RL: emptyTire('RL'), RR: emptyTire('RR') },
  damages: [],
  videoNotes: [],
  mechanicNotes: '',
  entryId: null,
  activeSince: null,
})

const KEY = 'rodi-scan-draft'

function mergeTire(pos: TirePosition, raw: Partial<TireDraft> | null | undefined): TireDraft {
  const base = emptyTire(pos)
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    ...raw,
    sidewall: raw.sidewall ?? null,
    code: typeof raw.code === 'string' ? raw.code : '',
    grooves: raw.grooves && typeof raw.grooves === 'object' ? { ...raw.grooves } : {},
  }
}

function load(): ScanDraft {
  const base = emptyDraft()
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return base
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return base
    const rawTires = parsed.tires && typeof parsed.tires === 'object' ? parsed.tires : {}
    return {
      ...base,
      ...parsed,
      color: typeof parsed.color === 'string' ? parsed.color : '',
      tires: {
        FL: mergeTire('FL', rawTires.FL),
        FR: mergeTire('FR', rawTires.FR),
        RL: mergeTire('RL', rawTires.RL),
        RR: mergeTire('RR', rawTires.RR),
      },
      damages: Array.isArray(parsed.damages) ? parsed.damages : [],
      videoNotes: Array.isArray(parsed.videoNotes) ? parsed.videoNotes : [],
    }
  } catch {
    /* borrador corrupto: se empieza de cero */
    return base
  }
}

export function tireDepths(t: TireDraft) {
  return {
    inner: t.grooves.inner?.depth_mm ?? null,
    center: t.grooves.center?.depth_mm ?? null,
    outer: t.grooves.outer?.depth_mm ?? null,
  }
}

export function sidewallDone(t: TireDraft): boolean {
  return Boolean(t.sidewall?.width_mm || t.sidewall?.rim_inches || t.sidewall?.brand || t.code.trim())
}

export function groovesDone(t: TireDraft): boolean {
  return ZONES.every((z) => typeof t.grooves[z]?.depth_mm === 'number')
}

export function tireDone(t: TireDraft): boolean {
  return sidewallDone(t) || groovesDone(t)
}

export function tireSizeLabel(t: TireDraft): string | null {
  const s = t.sidewall
  if (s?.width_mm && s?.aspect_ratio && s?.rim_inches) {
    return `${s.width_mm}/${s.aspect_ratio} R${s.rim_inches}`
  }
  if (s?.width_mm) {
    return `${s.width_mm}/${s.aspect_ratio ?? '?'} R${s.rim_inches ?? '?'}`
  }
  if (s?.rim_inches) {
    return s.brand ? `${s.brand} R${s.rim_inches}` : `R${s.rim_inches}`
  }
  if (s?.brand) return s.brand
  const code = t.code.trim()
  return code ? code.slice(0, 16) : null
}

/** Convierte el borrador al contrato del backend (POST /inspections). */
export function toInspection(d: ScanDraft): Inspection {
  const st = getSettings()
  return {
    entry_id: d.kind === 'exit' ? d.entryId : null,
    status: d.kind === 'entry' ? 'registered' : null,
    report_options: {
      reception_email: st.receptionEmail.trim() || null,
      include_prices: st.includePrices,
      include_photos: st.includePhotos,
      include_whatsapp: st.includeWhatsapp,
    },
    inspection_id: null,
    kind: d.kind,
    plate: d.plate.replace(/[\s-]/g, '').toUpperCase(),
    vehicle: { brand: d.brand || null, model: d.model || null, color: d.color || null },
    created_at: null,
    duration_seconds: d.startedAt ? Math.round((Date.now() - d.startedAt) / 1000) : null,
    client_language: d.clientLanguage,
    mechanic: d.mechanic || null,
    client_name: d.clientName || null,
    client_phone: d.clientPhone || null,
    mechanic_notes: d.mechanicNotes || null,
    tires: d.kind === 'exit' ? [] : POSITIONS.map((position) => {
      const t = d.tires[position]
      const depth = tireDepths(t)
      const readings = ALL_ZONES.map((z) => t.grooves[z]).filter(Boolean) as GrooveReading[]
      const validReadings = readings.filter((r) => typeof r.depth_mm === 'number')
      const methods = new Set(validReadings.map((r) => r.method))
      return {
        position,
        sidewall: t.sidewall,
        tread: validReadings.length
          ? {
              element: 'tire_tread' as const,
              images: readings.map((r) => r.image).filter(Boolean) as string[],
              depth_mm: depth,
              min_depth_mm: minDepth([depth.inner, depth.center, depth.outer]),
              wear_pattern: null,
              confidence: methods.has('vlm') ? 0.5 : 0.85,
              method: methods.size > 1 ? 'mixed' : ([...methods][0] ?? 'none'),
              debug_images: readings.map((r) => r.debug_image).filter(Boolean) as string[],
              notes: [],
            }
          : null,
        status: 'ok' as const,
        reasons: [],
        recommended_actions: [],
      }
    }),
    damages: d.damages.filter((x) => x.status !== 'discarded'),
    quote: [],
    summary: { tires_ok: 0, tires_watch: 0, tires_replace: 0, damages: 0 },
  }
}

interface ScanContext {
  draft: ScanDraft
  update: (patch: Partial<ScanDraft>) => void
  updateTire: (position: TirePosition, patch: Partial<TireDraft>) => void
  setGroove: (position: TirePosition, reading: GrooveReading) => void
  startClock: () => void
  reset: () => void
}

const Ctx = createContext<ScanContext | null>(null)

export function ScanProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<ScanDraft>(load)

  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(draft))
  }, [draft])

  const update = useCallback((patch: Partial<ScanDraft>) => setDraft((d) => ({ ...d, ...patch })), [])
  const updateTire = useCallback(
    (position: TirePosition, patch: Partial<TireDraft>) =>
      setDraft((d) => {
        const cur = d.tires[position] ?? emptyTire(position)
        return { ...d, tires: { ...d.tires, [position]: { ...cur, ...patch } } }
      }),
    [],
  )
  const setGroove = useCallback(
    (position: TirePosition, reading: GrooveReading) =>
      setDraft((d) => {
        const t = d.tires[position] ?? emptyTire(position)
        return { ...d, tires: { ...d.tires, [position]: { ...t, grooves: { ...t.grooves, [reading.zone]: reading } } } }
      }),
    [],
  )
  const startClock = useCallback(() => setDraft((d) => (d.startedAt ? d : { ...d, startedAt: Date.now() })), [])
  const reset = useCallback(() => setDraft(emptyDraft()), [])

  const value = useMemo(
    () => ({ draft, update, updateTire, setGroove, startClock, reset }),
    [draft, update, updateTire, setGroove, startClock, reset],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useScan() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useScan fuera de <ScanProvider>')
  return ctx
}
