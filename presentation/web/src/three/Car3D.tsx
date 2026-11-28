import { Canvas } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import type { Damage } from '../api/types'
import { ZONES } from '../config/zones'

// TODO: sustituir la caja por un modelo real con useGLTF('/models/car.glb')
function CarPlaceholder() {
  return (
    <mesh position={[0, 0.6, 0]}>
      <boxGeometry args={[1.8, 0.9, 4]} />
      <meshStandardMaterial color="#9AA4B1" />
    </mesh>
  )
}

export default function Car3D({ damages, onSelect }: { damages: Damage[]; onSelect?: (d: Damage) => void }) {
  return (
    <div className="h-96 w-full rounded-2xl bg-rodi-gray">
      <Canvas camera={{ position: [4, 3, 5], fov: 45 }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[5, 8, 5]} intensity={1.2} />
        <CarPlaceholder />
        {damages.map((d) => {
          const pos = ZONES[d.zone]
          if (!pos) return null
          return (
            <Html key={d.number} position={pos} center>
              <button
                onClick={() => onSelect?.(d)}
                className="grid h-7 w-7 place-items-center rounded-full bg-status-replace text-sm font-bold text-white shadow-lg"
              >
                {d.number}
              </button>
            </Html>
          )
        })}
        <OrbitControls enablePan={false} />
      </Canvas>
    </div>
  )
}
