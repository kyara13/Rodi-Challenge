// Tipos del contrato JSON (ver docs/contrato-json.md).
// Si el backend cambia, regenerar con:  npx openapi-typescript http://localhost:8000/openapi.json -o src/api/openapi.d.ts

export type TirePosition = 'FL' | 'FR' | 'RL' | 'RR'
export type TireStatus = 'ok' | 'watch' | 'replace'
export type WearPattern = 'even' | 'edges' | 'center' | 'inner' | 'outer'
export type Severity = 'low' | 'medium' | 'high'
export type Language = 'es' | 'ca' | 'pt' | 'en'

export interface Sidewall {
  element: 'tire_sidewall'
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
  dot: { week: number; year: number; age_years: number } | null
  confidence: number
}

export interface Tread {
  element: 'tire_tread'
  depth_mm: { inner: number | null; center: number | null; outer: number | null }
  min_depth_mm: number | null
  wear_pattern: WearPattern | null
  confidence: number
}

export interface TireResult {
  position: TirePosition
  sidewall: Sidewall | null
  tread: Tread | null
  status: TireStatus
  reasons: string[]
  recommended_actions: string[]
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
}

export interface QuoteLine {
  action: 'replace' | 'repair' | 'watch' | 'service'
  price_code: string
  quantity: number
  unit_price_eur: number
}

export interface Inspection {
  inspection_id: string
  kind: 'entry' | 'exit'
  plate: string
  vehicle: { brand: string; model: string; color: string }
  created_at: string
  duration_seconds: number | null
  client_language: Language
  tires: TireResult[]
  damages: Damage[]
  quote: QuoteLine[]
  summary: { tires_ok: number; tires_watch: number; tires_replace: number; damages: number }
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
