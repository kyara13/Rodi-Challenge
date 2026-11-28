import Placeholder from '../components/Placeholder'

export default function Compare() {
  return (
    <Placeholder
      title="Entrada vs. salida"
      todo={[
        'Daños de la entrada vs. daños de la salida (previous_damage_id)',
        'Marcar daños nuevos en rojo: "¿esta raya ya estaba?"',
      ]}
    />
  )
}
