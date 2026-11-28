// Escala oficial de Rodi para la profundidad del dibujo (la decisión final la toma el backend).
export const DEPTH_LEGAL_MIN_MM = 1.6 // mínimo legal UE
export const DEPTH_REPLACE_MM = 3.0
export const DEPTH_WATCH_MM = 4.0
export const DEPTH_NEW_MM = 8.0

export type DepthLevel = 'illegal' | 'change' | 'plan' | 'ok' | 'unknown'

export function depthLevel(mm: number | null | undefined): DepthLevel {
  if (mm === null || mm === undefined) return 'unknown'
  if (mm < DEPTH_LEGAL_MIN_MM) return 'illegal'
  if (mm < DEPTH_REPLACE_MM) return 'change'
  if (mm < DEPTH_WATCH_MM) return 'plan'
  return 'ok'
}

/** Color de relleno (barras, 3D) y colores de chip con contraste AA. Siempre acompañados de texto. */
export const LEVEL_STYLE: Record<DepthLevel, { fill: string; bg: string; fg: string }> = {
  illegal: { fill: '#C92A2A', bg: '#FDE2E2', fg: '#A11D1D' },
  change: { fill: '#E8590C', bg: '#FFE4D3', fg: '#A63E00' },
  plan: { fill: '#E0A100', bg: '#FFF4C2', fg: '#7A5B00' },
  ok: { fill: '#2F9E44', bg: '#E3F4EA', fg: '#1B6B3A' },
  unknown: { fill: '#C9CACD', bg: '#EDEDEA', fg: '#3F4044' },
}

export function depthColor(mm: number | null): string {
  return LEVEL_STYLE[depthLevel(mm)].fill
}

export function minDepth(values: (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number')
  return v.length ? Math.min(...v) : null
}

export function formatMm(mm: number | null | undefined): string {
  return mm === null || mm === undefined ? '—' : mm.toFixed(1).replace('.', ',')
}
