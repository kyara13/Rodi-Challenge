/**
 * Vibración del móvil para que el mecánico sepa el resultado sin mirar la pantalla.
 * Funciona en Android (navegador y app Capacitor con el permiso VIBRATE); en iPhone no hace nada.
 */
const PATTERNS = {
  tap: 30, // foto hecha
  success: [60, 40, 60], // medida correcta
  warning: [40, 60, 40, 60, 40], // medido, pero revisa (foto mejorable, IA, rueda a cambiar)
  error: [250, 120, 250], // no se pudo medir / error
} as const

export type Feedback = keyof typeof PATTERNS

export function vibrate(kind: Feedback) {
  try {
    navigator.vibrate?.(PATTERNS[kind] as number | number[])
  } catch {
    /* el dispositivo no vibra */
  }
}
