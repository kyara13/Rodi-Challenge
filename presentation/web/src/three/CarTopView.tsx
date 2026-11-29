import { Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { Canvas, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { TirePosition } from '../api/types'
import { CAR_MODEL } from '../config/zones'
import { CarModel, ModelBoundary, StudioLight } from './carModel'
import { topZoom, WHEEL_POS } from './topViewMath'

/** Cámara ortográfica desde arriba, con el morro hacia arriba de la pantalla. */
function TopCamera() {
  const { camera, size, invalidate } = useThree()
  useLayoutEffect(() => {
    camera.up.set(0, 0, 1)
    camera.position.set(0, 12, 0)
    camera.lookAt(0, 0, 0)
    const cam = camera as THREE.OrthographicCamera
    cam.zoom = topZoom(size.width, size.height)
    cam.updateProjectionMatrix()
    invalidate()
  }, [camera, size, invalidate])
  return null
}

/** Cuando el modelo ya está montado, pinta un frame y lo devuelve como imagen PNG. */
function Snapshot({ ready, onSnapshot }: { ready: boolean; onSnapshot: (dataUrl: string) => void }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    if (!ready) return
    // Dos frames de margen: entorno de luz y texturas ya subidas a la GPU
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => {
        gl.render(scene, camera)
        onSnapshot(gl.domElement.toDataURL('image/png'))
      })
    })
    return () => cancelAnimationFrame(id)
  }, [ready, gl, scene, camera, onSnapshot])
  return null
}

interface Props {
  /** Color de cada rueda ya medida (verde, amarillo, naranja, rojo). */
  tireColors: Partial<Record<TirePosition, string>>
  /** Rueda que toca medir ahora (aro azul alrededor). */
  highlight?: TirePosition | null
  /** Se llama con la imagen del coche ya pintado (la vista es fija: no hace falta mantener WebGL abierto). */
  onSnapshot: (dataUrl: string) => void
}

/** Coche 3D visto desde arriba en rayos X (carrocería semitransparente): se ven las 4 ruedas con el color de su estado.
 *  Se pinta una vez y se entrega como imagen; quien lo usa la guarda y desmonta el lienzo 3D. */
export default function CarTopView({ tireColors, highlight = null, onSnapshot }: Props) {
  const [ready, setReady] = useState(false)
  return (
    <Canvas
      orthographic
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ alpha: true, preserveDrawingBuffer: true }}
      camera={{ near: 0.1, far: 40 }}
    >
      <TopCamera />
      <StudioLight />
      <Suspense fallback={null}>
        <group position={CAR_MODEL.offset}>
          <ModelBoundary>
            <CarModel tireColors={tireColors} tireIntensity={0.9} xray onReady={() => setReady(true)} />
          </ModelBoundary>
          {highlight && (
            <>
              {/* Rueda que toca medir: aro azul de selección (color que no usa ningún estado de desgaste), con borde blanco */}
              <mesh position={[WHEEL_POS[highlight][0], 0.02, WHEEL_POS[highlight][2]]} rotation-x={-Math.PI / 2} renderOrder={11}>
                <ringGeometry args={[0.40, 0.56, 48]} />
                <meshBasicMaterial color="#FFFFFF" depthTest={false} transparent toneMapped={false} />
              </mesh>
              <mesh position={[WHEEL_POS[highlight][0], 0.03, WHEEL_POS[highlight][2]]} rotation-x={-Math.PI / 2} renderOrder={12}>
                <ringGeometry args={[0.43, 0.53, 48]} />
                <meshBasicMaterial color="#2563EB" depthTest={false} transparent toneMapped={false} />
              </mesh>
            </>
          )}
        </group>
        <Snapshot ready={ready} onSnapshot={onSnapshot} />
      </Suspense>
    </Canvas>
  )
}
