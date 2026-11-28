import { useTranslation } from 'react-i18next'

// Pantalla vacía temporal: se sustituye a medida que se construye cada vista
export default function Placeholder({ title, todo }: { title: string; todo: string[] }) {
  const { t } = useTranslation()
  return (
    <section>
      <h1 className="mb-1 text-2xl font-extrabold">{title}</h1>
      <p className="mb-4 text-sm text-gray-500">{t('common.todo')}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-gray-600">
        {todo.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  )
}
