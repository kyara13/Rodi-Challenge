import Placeholder from '../components/Placeholder'

export default function Capture() {
  return (
    <Placeholder
      title="Captura guiada"
      todo={[
        'Cronómetro visible (objetivo < 3 min)',
        'Paso 1: matrícula · Paso 2: 4 flancos · Paso 3: 4 bandas · Paso 4: vídeo 360°',
        'Silueta guía sobre la cámara (getUserMedia)',
        'Aviso si la foto sale borrosa u oscura → "Repetir foto"',
        'Enviar a /analyze/* y guardar en la inspección',
      ]}
    />
  )
}
