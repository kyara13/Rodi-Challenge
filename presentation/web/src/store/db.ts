import Dexie, { type Table } from 'dexie'
import type { Inspection } from '../api/types'

/** Imagen ya pintada del coche 3D visto desde arriba (una por combinación de colores y tamaño). */
export interface CarImage {
  key: string
  dataUrl: string
  at: number
}

// Copia local en el móvil: la app sigue funcionando si se cae la wifi durante la demo.
class LocalDB extends Dexie {
  inspections!: Table<Inspection, string>
  carImages!: Table<CarImage, string>
  constructor() {
    super('rodi-vision')
    this.version(1).stores({ inspections: 'inspection_id, plate, created_at' })
    // v2: imágenes del coche 3D. Antes iban en localStorage (~5 MB, compartido con la revisión en curso)
    this.version(2).stores({ inspections: 'inspection_id, plate, created_at', carImages: 'key, at' })
  }
}

export const localDB = new LocalDB()
