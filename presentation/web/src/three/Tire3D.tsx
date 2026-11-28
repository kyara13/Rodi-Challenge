import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { depthColor } from '../config/thresholds'

interface Props {
  inner: number | null
  center: number | null
  outer: number | null
}

// Neumático procedural: la banda se divide en 3 anillos (interior / centro / exterior)
// coloreados según la profundidad medida. Primera versión, para ir mejorando.
function TireMesh({ inner, center, outer }: Props) {
  const zones = [
    { depth: inner, offset: -0.22 },
    { depth: center, offset: 0 },
    { depth: outer, offset: 0.22 },
  ]
  return (
    <group rotation={[0, Math.PI / 2, 0]}>
      {zones.map((z, i) => (
        <mesh key={i} position={[0, 0, z.offset]}>
          <cylinderGeometry args={[1, 1, 0.22, 64, 1, true]} />
          <meshStandardMaterial color={depthColor(z.depth)} side={2} roughness={0.8} />
        </mesh>
      ))}
      {/* llanta */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.6, 0.6, 0.6, 48]} />
        <meshStandardMaterial color="#B8BCC2" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  )
}

export default function Tire3D(props: Props) {
  return (
    <div className="h-72 w-full rounded-2xl bg-rodi-gray">
      <Canvas camera={{ position: [2.5, 1.2, 2.5], fov: 45 }}>
        <ambientLight intensity={0.6} />
        <directionalLight position={[3, 5, 2]} intensity={1.2} />
        <TireMesh {...props} />
        <OrbitControls enablePan={false} />
      </Canvas>
    </div>
  )
}
