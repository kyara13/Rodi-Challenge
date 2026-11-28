import { useState } from 'react'
import Car3D from '../three/Car3D'
import type { Damage } from '../api/types'
import mock from '../mocks/inspection.json'

export default function Vehicle3D() {
  const [selected, setSelected] = useState<Damage | null>(null)
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">Ficha de entrada</h1>
      <Car3D damages={mock.damages as Damage[]} onSelect={setSelected} />
      {selected && (
        <div className="rounded-2xl border border-gray-200 p-4">
          <p className="font-bold">{selected.number}. {selected.zone}</p>
          <p className="text-sm text-gray-600">{selected.description}</p>
          {/* TODO: foto del frame con el círculo (bbox) + segundo del vídeo */}
        </div>
      )}
    </section>
  )
}
