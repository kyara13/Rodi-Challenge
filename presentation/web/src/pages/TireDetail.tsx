import { useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Tire3D from '../three/Tire3D'
import mock from '../mocks/inspection.json'

export default function TireDetail() {
  const { position } = useParams()
  const { t } = useTranslation()
  const tire = mock.tires.find((x) => x.position === position)
  const d = tire?.tread?.depth_mm
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-extrabold">{t(`tire.${position}`)}</h1>
      <Tire3D inner={d?.inner ?? null} center={d?.center ?? null} outer={d?.outer ?? null} />
      {/* TODO: datos del flanco (medida, carga, velocidad, DOT), causa del desgaste, acción recomendada */}
    </section>
  )
}
