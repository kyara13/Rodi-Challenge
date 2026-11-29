import AsyncStorage from '@react-native-async-storage/async-storage'
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { initApiUrl } from './api'
import { translate } from './i18n'
import type {
  ActiveCar,
  GrooveReading,
  Inspection,
  Lang,
  ScanDraft,
  ScreenRoute,
  TireDraft,
  TirePosition,
  Zone,
} from './types'
import { configureVoice } from './voice'

export const POSITIONS: TirePosition[] = ['FL', 'FR', 'RL', 'RR']
export const ZONES: Zone[] = ['inner', 'outer']
const ALL_ZONES: Zone[] = ['inner', 'center', 'outer']

const DRAFT_STORAGE_KEY = 'rodi-ios-scan-draft'
const SETTINGS_STORAGE_KEY = 'rodi-ios-settings'
const LANG_STORAGE_KEY = 'rodi-ios-lang'

const VALID_LANGS = new Set<Lang>(['es', 'ca', 'en', 'fr', 'pt'])

export interface AppSettings {
  mechanic: string
  receptionEmail: string
  voice: boolean
  includePrices: boolean
  includePhotos: boolean
  includeWhatsapp: boolean
}

const DEFAULT_SETTINGS: AppSettings = {
  mechanic: '',
  receptionEmail: '',
  voice: true,
  includePrices: true,
  includePhotos: true,
  includeWhatsapp: true,
}

function emptyTire(position: TirePosition): TireDraft {
  return {
    position,
    code: '',
    sidewall: null,
    grooves: {},
  }
}

function emptyDraft(lang: Lang = 'es'): ScanDraft {
  return {
    kind: 'entry',
    entryId: null,
    plate: '',
    brand: '',
    model: '',
    color: '',
    mileageKm: null,
    language: lang,
    clientName: '',
    clientPhone: '',
    mechanicNotes: '',
    decision: null,
    startedAt: null,
    tires: {
      FL: emptyTire('FL'),
      FR: emptyTire('FR'),
      RL: emptyTire('RL'),
      RR: emptyTire('RR'),
    },
    damages: [],
    videoUrl: null,
    videoNotes: [],
  }
}

function mergeTire(pos: TirePosition, raw: Partial<TireDraft> | null | undefined): TireDraft {
  const base = emptyTire(pos)
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    ...raw,
    position: pos,
    code: typeof raw.code === 'string' ? raw.code : '',
    sidewall: raw.sidewall ?? null,
    grooves: raw.grooves && typeof raw.grooves === 'object' ? { ...raw.grooves } : {},
  }
}

function parseStoredDraft(raw: string | null, fallbackLang: Lang): ScanDraft | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<ScanDraft> | null
    if (!parsed || typeof parsed !== 'object') return null
    const base = emptyDraft(fallbackLang)
    const rawTires =
      parsed.tires && typeof parsed.tires === 'object'
        ? (parsed.tires as Partial<Record<TirePosition, Partial<TireDraft>>>)
        : {}
    const parsedLang =
      typeof parsed.language === 'string' && VALID_LANGS.has(parsed.language as Lang)
        ? (parsed.language as Lang)
        : fallbackLang

    return {
      ...base,
      ...parsed,
      kind: parsed.kind === 'exit' ? 'exit' : 'entry',
      entryId: typeof parsed.entryId === 'string' ? parsed.entryId : null,
      plate: typeof parsed.plate === 'string' ? parsed.plate : '',
      brand: typeof parsed.brand === 'string' ? parsed.brand : '',
      model: typeof parsed.model === 'string' ? parsed.model : '',
      color: typeof parsed.color === 'string' ? parsed.color : '',
      mileageKm: typeof parsed.mileageKm === 'number' ? parsed.mileageKm : null,
      language: parsedLang,
      clientName: typeof parsed.clientName === 'string' ? parsed.clientName : '',
      clientPhone: typeof parsed.clientPhone === 'string' ? parsed.clientPhone : '',
      mechanicNotes: typeof parsed.mechanicNotes === 'string' ? parsed.mechanicNotes : '',
      decision:
        parsed.decision === 'accepted' || parsed.decision === 'rejected' ? parsed.decision : null,
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : null,
      tires: {
        FL: mergeTire('FL', rawTires.FL),
        FR: mergeTire('FR', rawTires.FR),
        RL: mergeTire('RL', rawTires.RL),
        RR: mergeTire('RR', rawTires.RR),
      },
      damages: Array.isArray(parsed.damages) ? parsed.damages : [],
      videoUrl: typeof parsed.videoUrl === 'string' ? parsed.videoUrl : null,
      videoNotes: Array.isArray(parsed.videoNotes) ? parsed.videoNotes : [],
    }
  } catch {
    return null
  }
}

function parseStoredSettings(raw: string | null): AppSettings | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<AppSettings> | null
    if (!parsed || typeof parsed !== 'object') return null
    return {
      mechanic: typeof parsed.mechanic === 'string' ? parsed.mechanic : DEFAULT_SETTINGS.mechanic,
      receptionEmail:
        typeof parsed.receptionEmail === 'string'
          ? parsed.receptionEmail
          : DEFAULT_SETTINGS.receptionEmail,
      voice: typeof parsed.voice === 'boolean' ? parsed.voice : DEFAULT_SETTINGS.voice,
      includePrices:
        typeof parsed.includePrices === 'boolean'
          ? parsed.includePrices
          : DEFAULT_SETTINGS.includePrices,
      includePhotos:
        typeof parsed.includePhotos === 'boolean'
          ? parsed.includePhotos
          : DEFAULT_SETTINGS.includePhotos,
      includeWhatsapp:
        typeof parsed.includeWhatsapp === 'boolean'
          ? parsed.includeWhatsapp
          : DEFAULT_SETTINGS.includeWhatsapp,
    }
  } catch {
    return null
  }
}

export function tireDepths(t: TireDraft): {
  inner: number | null
  center: number | null
  outer: number | null
  min: number | null
} {
  const inner =
    typeof t.grooves.inner?.depth_mm === 'number' && !Number.isNaN(t.grooves.inner.depth_mm)
      ? t.grooves.inner.depth_mm
      : null
  const center =
    typeof t.grooves.center?.depth_mm === 'number' && !Number.isNaN(t.grooves.center.depth_mm)
      ? t.grooves.center.depth_mm
      : null
  const outer =
    typeof t.grooves.outer?.depth_mm === 'number' && !Number.isNaN(t.grooves.outer.depth_mm)
      ? t.grooves.outer.depth_mm
      : null
  const values = [inner, center, outer].filter((v): v is number => v !== null)
  const min = values.length > 0 ? Math.min(...values) : null
  return { inner, center, outer, min }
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

export function toInspection(d: ScanDraft, settings: AppSettings): Inspection {
  return {
    inspection_id: null,
    kind: d.kind,
    entry_id: d.kind === 'exit' ? d.entryId : null,
    status:
      d.kind === 'entry'
        ? d.decision === 'rejected'
          ? 'rejected'
          : d.decision === 'accepted'
            ? 'in_progress'
            : 'registered'
        : null,
    decision: d.decision,
    plate: d.plate.replace(/[\s-]/g, '').toUpperCase(),
    vehicle: {
      brand: d.brand.trim() || null,
      model: d.model.trim() || null,
      color: d.color.trim() || null,
      mileage_km: d.mileageKm,
    },
    created_at: null,
    duration_seconds: d.startedAt
      ? Math.max(1, Math.round((Date.now() - d.startedAt) / 1000))
      : null,
    client_language: d.language,
    mechanic: settings.mechanic.trim() || null,
    mechanic_notes: d.mechanicNotes.trim() || null,
    client_name: d.clientName.trim() || null,
    client_phone: d.clientPhone.trim() || null,
    report_options: {
      reception_email: settings.receptionEmail.trim() || null,
      include_prices: settings.includePrices,
      include_photos: settings.includePhotos,
      include_whatsapp: settings.includeWhatsapp,
    },
    tires:
      d.kind === 'exit'
        ? []
        : POSITIONS.map((position) => {
            const t = d.tires[position] ?? emptyTire(position)
            const depth = tireDepths(t)
            const readings = ALL_ZONES.map((z) => t.grooves[z]).filter(
              (r): r is GrooveReading => Boolean(r),
            )
            const validReadings = readings.filter((r) => typeof r.depth_mm === 'number')
            const methods = new Set(validReadings.map((r) => r.method))

            return {
              position,
              sidewall: t.sidewall,
              tread: validReadings.length
                ? {
                    element: 'tire_tread' as const,
                    images: readings
                      .map((r) => r.image)
                      .filter((img): img is string => Boolean(img)),
                    depth_mm: {
                      inner: depth.inner,
                      center: depth.center,
                      outer: depth.outer,
                    },
                    min_depth_mm: depth.min,
                    wear_pattern: null,
                    confidence: methods.has('vlm') ? 0.5 : 0.85,
                    method: methods.size > 1 ? 'mixed' : ([...methods][0] ?? 'none'),
                    debug_images: readings
                      .map((r) => r.debug_image)
                      .filter((img): img is string => Boolean(img)),
                    notes: [],
                  }
                : null,
              status: 'ok' as const,
              reasons: [],
              recommended_actions: [],
            }
          }),
    damages: d.damages.filter((x) => (x.status as string | undefined) !== 'discarded'),
    quote: [],
    summary: { tires_ok: 0, tires_watch: 0, tires_replace: 0, damages: 0 },
  }
}

export interface ScanContextValue {
  draft: ScanDraft
  route: ScreenRoute
  navigate: (r: ScreenRoute) => void
  setDraft: (patch: Partial<ScanDraft>) => void
  updateTire: (pos: TirePosition, patch: Partial<TireDraft>) => void
  setGroove: (pos: TirePosition, g: GrooveReading) => void
  startClock: () => void
  startExit: (car: ActiveCar) => void
  reset: () => void
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => void
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: string, vars?: Record<string, string | number | undefined>) => string
}

const ScanContext = createContext<ScanContextValue | null>(null)

export function ScanProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [draft, setDraftState] = useState<ScanDraft>(() => emptyDraft('es'))
  const [route, setRoute] = useState<ScreenRoute>({ name: 'home' })
  const [settings, setSettingsState] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [lang, setLangState] = useState<Lang>('es')
  const [hydrated, setHydrated] = useState(false)

  const draftTouchedRef = useRef(false)
  const settingsTouchedRef = useRef(false)
  const langTouchedRef = useRef(false)
  const langRef = useRef<Lang>('es')
  langRef.current = lang

  useEffect(() => {
    let cancelled = false
    initApiUrl().catch(() => {})

    AsyncStorage.multiGet([DRAFT_STORAGE_KEY, SETTINGS_STORAGE_KEY, LANG_STORAGE_KEY])
      .then((entries) => {
        if (cancelled) return
        const map = new Map(entries)
        const rawLang = map.get(LANG_STORAGE_KEY) ?? null
        const resolvedLang: Lang =
          rawLang && VALID_LANGS.has(rawLang as Lang) ? (rawLang as Lang) : langRef.current

        if (!langTouchedRef.current && rawLang && VALID_LANGS.has(rawLang as Lang)) {
          setLangState(resolvedLang)
        }

        const storedSettings = parseStoredSettings(map.get(SETTINGS_STORAGE_KEY) ?? null)
        if (!settingsTouchedRef.current && storedSettings) {
          setSettingsState(storedSettings)
        }

        const storedDraft = parseStoredDraft(map.get(DRAFT_STORAGE_KEY) ?? null, resolvedLang)
        if (!draftTouchedRef.current && storedDraft) {
          setDraftState(storedDraft)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHydrated(true)
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    configureVoice({ enabled: settings.voice, lang })
  }, [settings.voice, lang])

  useEffect(() => {
    if (!hydrated) return
    AsyncStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft)).catch(() => {})
  }, [draft, hydrated])

  useEffect(() => {
    if (!hydrated) return
    AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings)).catch(() => {})
  }, [settings, hydrated])

  useEffect(() => {
    if (!hydrated) return
    AsyncStorage.setItem(LANG_STORAGE_KEY, lang).catch(() => {})
  }, [lang, hydrated])

  const navigate = useCallback((r: ScreenRoute) => {
    setRoute(r)
  }, [])

  const setDraft = useCallback((patch: Partial<ScanDraft>) => {
    draftTouchedRef.current = true
    setDraftState((prev) => ({ ...prev, ...patch }))
  }, [])

  const updateTire = useCallback((pos: TirePosition, patch: Partial<TireDraft>) => {
    draftTouchedRef.current = true
    setDraftState((prev) => {
      const current = prev.tires[pos] ?? emptyTire(pos)
      return {
        ...prev,
        tires: {
          ...prev.tires,
          [pos]: { ...current, ...patch, position: pos },
        },
      }
    })
  }, [])

  const setGroove = useCallback((pos: TirePosition, g: GrooveReading) => {
    draftTouchedRef.current = true
    setDraftState((prev) => {
      const current = prev.tires[pos] ?? emptyTire(pos)
      return {
        ...prev,
        tires: {
          ...prev.tires,
          [pos]: {
            ...current,
            position: pos,
            grooves: {
              ...current.grooves,
              [g.zone]: g,
            },
          },
        },
      }
    })
  }, [])

  const startClock = useCallback(() => {
    draftTouchedRef.current = true
    setDraftState((prev) => (prev.startedAt ? prev : { ...prev, startedAt: Date.now() }))
  }, [])

  const startExit = useCallback((car: ActiveCar) => {
    draftTouchedRef.current = true
    setDraftState({
      ...emptyDraft(langRef.current),
      kind: 'exit',
      entryId: car.entry_id,
      plate: car.plate,
      brand: car.brand ?? '',
      model: car.model ?? '',
      clientName: car.client_name ?? '',
      startedAt: Date.now(),
    })
    setRoute({ name: 'video' })
  }, [])

  const reset = useCallback(() => {
    draftTouchedRef.current = true
    setDraftState(emptyDraft(langRef.current))
  }, [])

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    settingsTouchedRef.current = true
    setSettingsState((prev) => ({ ...prev, ...patch }))
  }, [])

  const setLang = useCallback((l: Lang) => {
    langTouchedRef.current = true
    setLangState(l)
  }, [])

  const t = useCallback(
    (key: string, vars?: Record<string, string | number | undefined>) => translate(lang, key, vars),
    [lang],
  )

  const value = useMemo<ScanContextValue>(
    () => ({
      draft,
      route,
      navigate,
      setDraft,
      updateTire,
      setGroove,
      startClock,
      startExit,
      reset,
      settings,
      updateSettings,
      lang,
      setLang,
      t,
    }),
    [
      draft,
      route,
      navigate,
      setDraft,
      updateTire,
      setGroove,
      startClock,
      startExit,
      reset,
      settings,
      updateSettings,
      lang,
      setLang,
      t,
    ],
  )

  return <ScanContext.Provider value={value}>{children}</ScanContext.Provider>
}

export function useScan(): {
  draft: ScanDraft
  route: ScreenRoute
  navigate: (r: ScreenRoute) => void
  setDraft: (patch: Partial<ScanDraft>) => void
  updateTire: (pos: TirePosition, patch: Partial<TireDraft>) => void
  setGroove: (pos: TirePosition, g: GrooveReading) => void
  startClock: () => void
  startExit: (car: ActiveCar) => void
  reset: () => void
  settings: AppSettings
  updateSettings: (patch: Partial<AppSettings>) => void
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: string, vars?: Record<string, string | number | undefined>) => string
} {
  const ctx = useContext(ScanContext)
  if (!ctx) {
    throw new Error('useScan must be used inside <ScanProvider>')
  }
  return ctx
}
