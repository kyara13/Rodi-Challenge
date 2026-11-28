import Dexie, { type Table } from 'dexie'
import type { Inspection } from '../api/types'

// Copia local en el móvil: la app sigue funcionando si se cae la wifi durante la demo.
class LocalDB extends Dexie {
  inspections!: Table<Inspection, string>
  constructor() {
    super('rodi-vision')
    this.version(1).stores({ inspections: 'inspection_id, plate, created_at' })
  }
}

export const localDB = new LocalDB()
