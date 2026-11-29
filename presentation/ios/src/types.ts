export type Lang = 'es' | 'ca' | 'en' | 'fr' | 'pt'
export type TirePosition = 'FL' | 'FR' | 'RL' | 'RR'
export type Zone = 'inner' | 'center' | 'outer'
export type InspectionKind = 'entry' | 'exit'
export type CarStatus = 'registered' | 'in_progress' | 'ready' | 'delivered' | 'rejected'
export type CameraMode = 'plate' | 'tire' | 'tread'

export interface CameraStep {
  id: string
  mode: CameraMode
  title: string
  voice?: string
}
export type StepState = 'busy' | 'ok' | 'warn' | 'error'

export type ScreenRoute =
  | { name: 'home' }
  | { name: 'plate' }
  | { name: 'tires' }
  | { name: 'tireScan'; position: TirePosition }
  | { name: 'video' }
  | { name: 'summary' }
  | { name: 'send' }
  | { name: 'history' }
  | { name: 'settings' }

export interface DotInfo {
  week?: number | null
  year?: number | null
  age_years?: number | null
}

export interface Sidewall {
  element?: 'tire_sidewall'
  image?: string | null
  raw_text?: string | null
  width_mm?: number | null
  aspect_ratio?: number | null
  construction?: string | null
  rim_inches?: number | null
  load_index?: number | null
  load_kg?: number | null
  speed_rating?: string | null
  speed_kmh?: number | null
  brand?: string | null
  model?: string | null
  dot?: DotInfo | null
  extra_load?: boolean | null
  winter?: boolean | null
  age_status?: 'ok' | 'revisar' | 'sustituir' | null
  notes?: string[]
  confidence?: number
}

export interface GrooveReading {
  zone: Zone
  depth_mm: number | null
  method: string
  image: string | null
  debug_image: string | null
  quality_warnings: string[]
}

export interface TreadDepth {
  inner: number | null
  center: number | null
  outer: number | null
}

export interface Tread {
  element?: 'tire_tread'
  images?: string[]
  depth_mm: TreadDepth
  min_depth_mm?: number | null
  wear_pattern?: 'even' | 'center' | 'edges' | 'inner' | 'outer' | null
  confidence?: number
  method?: string
  debug_images?: string[]
  notes?: string[]
}

export interface TireResult {
  position: TirePosition
  sidewall?: Sidewall | null
  tread?: Tread | null
  status: 'ok' | 'watch' | 'replace'
  reasons: string[]
  recommended_actions: string[]
  wear_explanation?: string | null
  remaining_km_estimate?: number | null
}

export interface Damage {
  number: number
  zone: string
  damage_type: string
  description: string
  severity: 'low' | 'medium' | 'high'
  video_second?: number | null
  frame?: string | null
  confidence?: number
  status?: 'confirmed' | 'pending'
}

export interface QuoteLine {
  action: 'replace' | 'service'
  price_code: string
  quantity: number
  unit_price_eur: number
  reason?: string | null
  label?: string | null
}

export interface Inspection {
  inspection_id?: string | null
  kind: InspectionKind
  entry_id?: string | null
  status?: CarStatus | null
  decision?: 'accepted' | 'rejected' | null
  plate: string
  vehicle: { brand?: string | null; model?: string | null; color?: string | null; mileage_km?: number | null }
  created_at?: string | null
  duration_seconds?: number | null
  client_language: Lang
  mechanic?: string | null
  mechanic_notes?: string | null
  client_name?: string | null
  client_phone?: string | null
  report_options?: {
    reception_email?: string | null
    include_prices: boolean
    include_photos: boolean
    include_whatsapp: boolean
  }
  tires: TireResult[]
  damages: Damage[]
  quote: QuoteLine[]
  total_eur?: number
  summary?: {
    tires_ok: number
    tires_watch: number
    tires_replace: number
    damages: number
  }
}

export interface TireDraft {
  position: TirePosition
  code: string
  sidewall: Sidewall | null
  grooves: Partial<Record<Zone, GrooveReading>>
}

export interface ScanDraft {
  kind: InspectionKind
  entryId: string | null
  plate: string
  brand: string
  model: string
  color: string
  mileageKm: number | null
  language: Lang
  clientName: string
  clientPhone: string
  mechanicNotes: string
  decision: 'accepted' | 'rejected' | null
  startedAt: number | null
  tires: Record<TirePosition, TireDraft>
  damages: Damage[]
  videoUrl: string | null
  videoNotes: string[]
}

export interface PlateRead {
  plate: string | null
  country?: string | null
  brand?: string | null
  model?: string | null
  color?: string | null
  confidence: number
}

export interface PlateState {
  plate: string
  known: boolean
  brand?: string | null
  model?: string | null
  client_name?: string | null
  active_entry_id?: string | null
  active_status?: CarStatus | null
  active_since?: string | null
  next_step?: 'entry' | 'exit'
}

export interface ActiveCar {
  plate: string
  brand?: string | null
  model?: string | null
  entry_id: string
  entry_at: string
  client_name?: string | null
  status: CarStatus
  exit_id?: string | null
  exit_at?: string | null
  tires_replace: number
  damages: number
}

export interface InspectionRow {
  id: string
  plate: string
  brand?: string | null
  model?: string | null
  kind: InspectionKind
  created_at: string
  entry_id?: string | null
  status?: CarStatus | null
  mechanic?: string | null
  client_name?: string | null
  duration_seconds?: number | null
  report_sent: boolean
  tires_replace: number
  damages: number
  total_eur: number
}

export interface WearForecast {
  position: TirePosition
  current_mm: number
  mm_per_1000km?: number | null
  km_to_3mm?: number | null
  km_to_legal?: number | null
  months_to_replace?: number | null
  readings_count: number
}
