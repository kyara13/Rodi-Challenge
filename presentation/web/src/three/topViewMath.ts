// Geometría de la vista desde arriba (sin three.js, para poder usarla fuera del chunk 3D).
import type { TirePosition } from '../api/types'
import { CAR_MODEL } from '../config/zones'

// Centro de cada rueda en el modelo (glTF: frente +Z, izquierda del coche +X)
export const WHEEL_POS: Record<TirePosition, [number, number, number]> = {
  FL: [0.824, 0, 3.095],
  FR: [-0.824, 0, 3.095],
  RL: [0.822, 0, 0],
  RR: [-0.822, 0, 0],
}

/** Píxeles por metro: cabe todo con margen, largo del coche (5,25 m) y ancho con los anillos (~2,8 m). */
export function topZoom(width: number, height: number) {
  return Math.min(height / 5.9, width / 3.0)
}

/** Posición en pantalla (px, desde arriba-izquierda) del centro de una rueda en la vista desde arriba. */
export function wheelScreenPos(p: TirePosition, width: number, height: number) {
  const z = topZoom(width, height)
  const [x, , wz] = WHEEL_POS[p]
  const zc = wz + CAR_MODEL.offset[2] // coche centrado
  // Morro arriba y lado izquierdo del coche (+X) a la izquierda de la pantalla
  return { left: width / 2 - x * z, top: height / 2 - zc * z }
}
