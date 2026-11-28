import type { Inspection, Sidewall, Tread, VehicleHistoryRow } from './types'
import mockInspection from '../mocks/inspection.json'

// VITE_API_URL en .env.local · VITE_USE_MOCKS=true para trabajar sin backend
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true'

async function postImages<T>(path: string, files: File[]): Promise<T> {
  const form = new FormData()
  files.forEach((f) => form.append('files', f))
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body: form })
  if (!res.ok) throw new Error(`${path} → ${res.status}`)
  return res.json()
}

export const api = {
  analyzeSidewall: (file: File) => postImages<Sidewall>('/analyze/sidewall', [file]),
  analyzeTread: (files: File[]) => postImages<Tread>('/analyze/tread', files),

  async getInspection(id: string): Promise<Inspection> {
    if (USE_MOCKS) return mockInspection as Inspection
    const res = await fetch(`${API_URL}/inspections/${id}`)
    return res.json()
  },

  async getHistory(): Promise<VehicleHistoryRow[]> {
    const res = await fetch(`${API_URL}/vehicles/history`)
    return res.json()
  },
}
