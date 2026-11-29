import { Navigate, Outlet, Route, Routes, useParams } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'
import TireDetail from './pages/TireDetail'
import Report from './pages/Report'
import History from './pages/History'
import Compare from './pages/Compare'
import CameraTest from './pages/CameraTest'
import Plate from './pages/scan/Plate'
import Tires from './pages/scan/Tires'
import TireScan from './pages/scan/TireScan'
import Summary from './pages/scan/Summary'
import Video from './pages/scan/Video'
import Send from './pages/scan/Send'
import Settings from './pages/Settings'
import { ScanProvider } from './store/scan'

/** Flujo del mecánico a pantalla completa: cada paso lleva su propia cabecera con cronómetro. */
function ScanLayout() {
  return (
    <main className="h-full overflow-y-auto bg-[#F4F4F2] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <Outlet />
    </main>
  )
}

function KeyedTireScan() {
  const { position } = useParams()
  return <TireScan key={position} />
}

export default function App() {
  return (
    <ScanProvider>
      <Routes>
        <Route path="/camera-test" element={<CameraTest />} />
        <Route path="/scan" element={<ScanLayout />}>
          <Route path="plate" element={<Plate />} />
          <Route path="tires" element={<Tires />} />
          <Route path="tire/:position" element={<KeyedTireScan />} />
          <Route path="summary" element={<Summary />} />
          <Route path="video" element={<Video />} />
          <Route path="send" element={<Send />} />
        </Route>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/tire/:position" element={<TireDetail />} />
          <Route path="/vehicle" element={<Navigate to="/history" replace />} />
          <Route path="/report" element={<Report />} />
          <Route path="/history" element={<History />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/compare/:plate" element={<Compare />} />
        </Route>
      </Routes>
    </ScanProvider>
  )
}
