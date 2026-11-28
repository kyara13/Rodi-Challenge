import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import Home from './pages/Home'
import Capture from './pages/Capture'
import TireDetail from './pages/TireDetail'
import Vehicle3D from './pages/Vehicle3D'
import Report from './pages/Report'
import History from './pages/History'
import Compare from './pages/Compare'
import CameraTest from './pages/CameraTest'

export default function App() {
  return (
    <Routes>
      <Route path="/camera-test" element={<CameraTest />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/capture" element={<Capture />} />
        <Route path="/tire/:position" element={<TireDetail />} />
        <Route path="/vehicle" element={<Vehicle3D />} />
        <Route path="/report" element={<Report />} />
        <Route path="/history" element={<History />} />
        <Route path="/compare/:plate" element={<Compare />} />
      </Route>
    </Routes>
  )
}
