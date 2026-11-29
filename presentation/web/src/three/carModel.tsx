import { Component, useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { Environment, Lightformer, useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import type { TirePosition } from '../api/types'
import { CAR_MODEL } from '../config/zones'

// Piezas comunes de las vistas 3D del coche (mapa de daños y esquema de ruedas).
// El modelo se empieza a descargar en cuanto se importa este módulo (chunk aparte, con React.lazy).
useGLTF.preload(CAR_MODEL.url)

export const WHEELS: TirePosition[] = ['FL', 'FR', 'RL', 'RR']

type StdMaterial = THREE.MeshStandardMaterial & Partial<Pick<THREE.MeshPhysicalMaterial, 'transmission'>>

function wheelOf(o: THREE.Object3D | null): TirePosition | null {
  for (let n = o; n; n = n.parent) {
    const m = /^Wheel_(FL|FR|RL|RR)/.exec(n.name)
    if (m) return m[1] as TirePosition
  }
  return null
}

interface CarModelProps {
  /** Color de cada neumático según su estado (si se ha medido). */
  tireColors?: Partial<Record<TirePosition, string>>
  /** Intensidad del tinte de los neumáticos (0-1). */
  tireIntensity?: number
  /** Rayos X: carrocería semitransparente y sin interior; las ruedas se ven enteras con su color. */
  xray?: boolean
  onWheel?: (p: TirePosition) => void
  onReady?: () => void
}

/** El coche real (public/models/car.glb). Ruedas: nodos Wheel_FL/FR/RL/RR. */
export function CarModel({ tireColors, tireIntensity = 0.35, xray = false, onWheel, onReady }: CarModelProps) {
  const { scene } = useGLTF(CAR_MODEL.url)
  const car = useMemo(() => {
    const root = scene.clone(true)
    root.traverse((o) => {
      if (xray && o.name === 'Interior') o.visible = false
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const inWheel = wheelOf(mesh) !== null
      const mats = ([] as THREE.Material[]).concat(mesh.material).map((m) => {
        let mat = m as StdMaterial
        if (xray && !inWheel) {
          mat = mat.clone()
          mat.transparent = true
          mat.opacity = Math.min(mat.opacity, 0.3)
          mat.depthWrite = false
        }
        // Cristal: la "transmisión" obliga a three.js a pintar la escena dos veces en cada frame (lento en móvil).
        // Se pinta como cristal tintado semitransparente: el aspecto es prácticamente el mismo.
        if (mat.transmission && mat.transmission > 0) {
          mat.transmission = 0
          mat.transparent = true
          mat.opacity = Math.min(mat.opacity, 0.55)
          mat.depthWrite = false
        }
        return mat
      })
      mesh.material = Array.isArray(mesh.material) ? mats : mats[0]
    })
    return root
  }, [scene, xray])

  // Tinte del neumático según su estado: se clona solo el material de la goma de cada rueda
  useLayoutEffect(() => {
    for (const pos of WHEELS) {
      const color = tireColors?.[pos]
      car.getObjectByName(`Wheel_${pos}`)?.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        const current = mesh.material as StdMaterial
        const original = (mesh.userData.tireMaterial as StdMaterial | undefined) ?? current
        if (original.name !== 'PK_Tire') return
        mesh.userData.tireMaterial = original
        if (!color) {
          mesh.material = original
          return
        }
        const tinted = original.clone()
        tinted.emissive = new THREE.Color(color)
        tinted.emissiveIntensity = tireIntensity
        mesh.material = tinted
      })
    }
  }, [car, tireColors, tireIntensity])

  useEffect(() => {
    onReady?.()
  }, [car, onReady])

  const onClick = onWheel
    ? (e: ThreeEvent<MouseEvent>) => {
        const hit = e.intersections.map((i) => wheelOf(i.object)).find((p) => p !== null)
        if (hit) {
          e.stopPropagation()
          onWheel(hit)
        }
      }
    : undefined

  return <primitive object={car} onClick={onClick} />
}

/** Si el .glb no carga (archivo que falta, móvil sin WebGL…), se enseña una caja en vez de romper la pantalla. */
export class ModelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('[Car3D] no se pudo cargar el modelo 3D:', error)
  }
  render() {
    if (this.state.failed) {
      return (
        <mesh position={[0, 0.9, 1.435]}>
          <boxGeometry args={[1.95, 1.8, 5.25]} />
          <meshStandardMaterial color="#9AA4B1" />
        </mesh>
      )
    }
    return this.props.children
  }
}

/** Luz de estudio generada en el propio móvil: sin descargar HDRI de internet (funciona sin conexión). */
export function StudioLight({ overhead = 2.2 }: { overhead?: number }) {
  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[5, 8, 5]} intensity={1.1} />
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={overhead} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 12, 1]} />
        <Lightformer intensity={1.2} position={[-6, 1.5, 0]} rotation-y={Math.PI / 2} scale={[12, 2.5, 1]} />
        <Lightformer intensity={1.2} position={[6, 1.5, 0]} rotation-y={-Math.PI / 2} scale={[12, 2.5, 1]} />
        <Lightformer intensity={0.8} position={[0, 1.5, 7]} scale={[10, 2.5, 1]} />
        <Lightformer intensity={0.8} position={[0, 1.5, -7]} rotation-y={Math.PI} scale={[10, 2.5, 1]} />
      </Environment>
    </>
  )
}
