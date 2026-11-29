// Tipos del contrato JSON = business/domain/models.py (ver docs/contrato-json.md).
// Si el backend cambia, regenerar con:  npx openapi-typescript http://localhost:8000/openapi.json -o src/api/openapi.d.ts

export type TirePosition = 'FL' | 'FR' | 'RL' | 'RR'
export type TireStatus = 'ok' | 'watch' | 'replace'
export type WearPattern = 'even' | 'edges' | 'center' | 'inner' | 'outer'
export type Severity = 'low' | 'medium' | 'high'
export type Language = 'fr' | 'es' | 'ca' | 'pt' | 'en'
export type Zone = 'inner' | 'center' | 'outer'
export type CarStatus = 'registered' | 'in_progress' | 'delivered' | 'rejected'

export interface Sidewall {
  element: 'tire_sidewall'
  image?: string | null
  raw_text: string | null
  width_mm: number | null
  aspect_ratio: number | null
  construction: string | null
  rim_inches: number | null
  load_index: number | null
  load_kg: number | null
  speed_rating: string | null
  speed_kmh: number | null
  brand: string | null
  model?: string | null
  dot: { week: number; year: number; age_years: number } | null
  extra_load?: boolean | null
  winter?: boolean | null
  age_status?: string | null
  notes?: string[]
  confidence: number
}

export interface Tread {
  element: 'tire_tread'
  images?: string[]
  depth_mm: { inner: number | null; center: number | null; outer: number | null }
  min_depth_mm: number | null
  wear_pattern: WearPattern | null
  confidence: number
  method?: string
  debug_images?: string[]
  notes?: string[]
}

/** Una foto de una ranura (nivel 3 paso a paso). */
export interface GrooveReading {
  zone: Zone
  depth_mm: number | null
  method: string // 'cv' moneda · 'vlm' IA · 'manual' · 'none'
  image: string | null
  debug_image: string | null // foto con la moneda (rojo) y la banda (azul/verde) marcadas
  quality_warnings: string[]
}

export interface TireResult {
  position: TirePosition
  sidewall: Sidewall | null
  tread: Tread | null
  status: TireStatus
  reasons: string[]
  recommended_actions: string[]
  wear_explanation?: string | null
  remaining_km_estimate?: number | null
}

export interface Damage {
  element: 'damage'
  number: number
  zone: string
  damage_type: 'scratch' | 'dent' | 'crack' | 'chip' | 'rim_scuff' | 'other'
  description: string
  severity: Severity
  video_second: number | null
  frame: string | null
  bbox: { x: number; y: number; w: number; h: number } | null
  confidence: number
  status?: 'pending' | 'confirmed' | 'discarded'
}

export interface QuoteLine {
  action: 'replace' | 'repair' | 'watch' | 'service'
  price_code: string
  quantity: number
  unit_price_eur: number
  label?: string | null
  reason?: string | null
}

export interface Inspection {
  inspection_id: string | null
  kind: 'entry' | 'exit'
  plate: string
  vehicle: { brand: string | null; model: string | null; color: string | null }
  created_at: string | null
  duration_seconds: number | null
  client_language: Language
  tires: TireResult[]
  damages: Damage[]
  quote: QuoteLine[]
  summary: { tires_ok: number; tires_watch: number; tires_replace: number; damages: number }
  mechanic?: string | null
  client_name?: string | null
  client_phone?: string | null
  mechanic_notes?: string | null
  total_eur?: number | null
  status?: CarStatus | null
  entry_id?: string | null
  decision?: 'accepted' | 'rejected' | null
  report_options?: {
    reception_email: string | null
    include_prices: boolean
    include_photos: boolean
    include_whatsapp: boolean
  }
}

export interface PlateState {
  plate: string
  known: boolean
  brand: string | null
  model: string | null
  client_name: string | null
  active_entry_id: string | null
  active_status: CarStatus | null
  active_since: string | null
  next_step: 'entry' | 'exit'
}

export interface InspectionRow {
  id: string
  plate: string
  brand: string | null
  model: string | null
  kind: 'entry' | 'exit'
  created_at: string
  entry_id: string | null
  status: CarStatus | null
  mechanic: string | null
  client_name: string | null
  duration_seconds: number | null
  tires_replace: number
  damages: number
  total_eur: number
  report_sent: boolean
}

export interface ActiveCar {
  plate: string
  brand: string | null
  model: string | null
  entry_id: string
  entry_at: string
  status: CarStatus
  status_updated_at: string | null
  exit_id: string | null
  exit_at: string | null
  tires_replace: number
  damages: number
  client_name: string | null
}

export interface Video360Result {
  plate: string | null
  vehicle: string | null
  color: string | null
  damages: Damage[]
  notes: string[]
  video: string | null
}

export interface SaveResult {
  inspection: Inspection
  status: { database?: string; email?: string; webhook?: string; subject?: string; new_damages?: number[] }
}

export interface VehicleHistoryRow {
  plate: string
  brand: string | null
  model: string | null
  visits: number
  tires_replaced: number
  total_jobs: number
  last_visit: string | null
}

/** Historial del dibujo y predicción (Tiger Data) = WearPoint / WearForecast / WorkshopDashboard del backend. */
export interface WearPoint {
  day: string
  min_mm: number
  mileage_km: number | null
  demo: boolean
}

export interface WearForecast {
  position: TirePosition
  points: WearPoint[]
  mm_per_month: number | null
  mm_per_10000_km: number | null
  replace_date: string | null
  legal_date: string | null
  replace_km: number | null
  replaced_since: string | null
  demo: boolean
}

export interface WorkshopDashboard {
  backend: string
  cars_this_week: number
  tires_to_change: number
  damages_per_day: [string, number][]
  to_call: [string, TirePosition, string, boolean][]
}
