import { useState } from 'react'
import CameraView, { type CameraMode } from '../components/CameraView'

/** Página de prueba: abre la cámara en cada modo y enseña la foto hecha. Ruta: /camera-test */
export default function CameraTest() {
  const [mode, setMode] = useState<CameraMode | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)

  const titles: Record<CameraMode, string> = {
    plate: 'Leer matrícula',
    tire: 'Escanear el flanco',
    tread: 'Medir el dibujo',
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold uppercase">Prueba de cámara</h1>

      <div className="grid grid-cols-3 gap-2">
        {(Object.keys(titles) as CameraMode[]).map((m) => (
          <button key={m} onClick={() => setMode(m)} className="h-14 rounded-xl bg-rodi-yellow font-bold uppercase text-black">
            {m === 'plate' ? 'Matrícula' : m === 'tire' ? 'Rueda' : 'Banda'}
          </button>
        ))}
      </div>

      {photo && <img src={photo} alt="Foto hecha" className="w-full rounded-xl" />}

      {mode && (
        <CameraView
          mode={mode}
          title={titles[mode]}
          subtitle="Trasera izquierda · prueba"
          onClose={() => setMode(null)}
          onCapture={(file) => {
            setPhoto(URL.createObjectURL(file))
            setMode(null)
            // Aquí, en la app real: api.analyzeSidewall(file), api.analyzeTread([file])...
          }}
        />
      )}
    </section>
  )
}
