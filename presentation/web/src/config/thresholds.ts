// Umbrales para colorear la profundidad en la UI (la decisión oficial la toma el backend).
export const DEPTH_LEGAL_MIN_MM = 1.6 // mínimo legal UE
export const DEPTH_REPLACE_MM = 3.0
export const DEPTH_WATCH_MM = 4.0

export function depthColor(mm: number | null): string {
  if (mm === null) return '#9CA3AF'
  if (mm < DEPTH_REPLACE_MM) return '#E5383B'
  if (mm < DEPTH_WATCH_MM) return '#F5A300'
  return '#1DB954'
}
