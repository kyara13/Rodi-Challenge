import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export default function Home() {
  const { t } = useTranslation()
  return (
    <section className="flex flex-col gap-6">
      <div className="rounded-2xl bg-rodi-dark p-6 text-white">
        <h1 className="text-3xl font-extrabold">{t('app.name')}</h1>
        <p className="mt-2 text-white/70">{t('app.tagline')}</p>
      </div>
      <Link to="/capture" className="rounded-2xl bg-rodi-yellow py-4 text-center text-lg font-extrabold text-rodi-dark">
        {t('nav.capture')}
      </Link>
      {/* TODO: buscador por matrícula + últimas revisiones */}
    </section>
  )
}
