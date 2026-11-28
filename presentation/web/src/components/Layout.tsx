import { NavLink, Outlet } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { History, Home, ScanLine, Settings } from 'lucide-react'
import LanguageSwitcher from './LanguageSwitcher'

const NAV = [
  { to: '/', icon: Home, key: 'nav.home' },
  { to: '/scan/plate', icon: ScanLine, key: 'nav.capture' },
  { to: '/history', icon: History, key: 'nav.history' },
  { to: '/settings', icon: Settings, key: 'nav.settings' },
]

// Estructura móvil: cabecera arriba, contenido, barra de navegación abajo
export default function Layout() {
  const { t } = useTranslation()
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between bg-rodi-dark px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-white">
        <span className="text-lg font-extrabold">
          <span className="text-rodi-yellow">RODI</span> VISION
        </span>
        <LanguageSwitcher />
      </header>

      <main className="flex-1 overflow-y-auto p-4">
        <Outlet />
      </main>

      <nav className="grid grid-cols-4 border-t border-gray-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {NAV.map(({ to, icon: Icon, key }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 py-2 text-xs ${isActive ? 'text-rodi-dark font-bold' : 'text-gray-400'}`
            }
          >
            <Icon size={22} />
            {t(key)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
