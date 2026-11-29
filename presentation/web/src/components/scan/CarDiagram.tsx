import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Check, Loader2 } from 'lucide-react'
import type { TirePosition } from '../../api/types'
import { depthLevel, formatMm, LEVEL_STYLE } from '../../config/thresholds'
import LevelChip from './LevelChip'
import { localDB } from '../../store/db'

import { wheelScreenPos } from '../../three/topViewMath'

// three.js + el modelo en un chunk aparte (solo se carga si hace falta pintar una imagen nueva)
const loadTopView = () => import('../../three/CarTopView')
const CarTopView = lazy(loadTopView)

// La vista desde arriba es fija: se pinta en 3D una vez por combinación de colores y se guarda como imagen.
// Así, al volver a esta pantalla (o al resumen) el coche sale al instante y no se abre WebGL cada vez.
// Se guardan en memoria (al instante) y en IndexedDB (sobrevive a cerrar la app). No en localStorage:
// allí solo caben ~5 MB, compartidos con la revisión en curso, y llenarlo podía romper el guardado.
const CACHE_PREFIX = 'rodi-car-top:'
const MAX_STORED = 12
const memoryCache = new Map<string, string>()
let lastImage: string | null = null

// Limpieza única de las imágenes que guardaban versiones anteriores en localStorage
try {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(CACHE_PREFIX))
    .forEach((k) => localStorage.removeItem(k))
} catch {
  /* sin acceso a localStorage: nada que limpiar */
}

function readMemory(key: string): string | null {
  return memoryCache.get(key) ?? null
}

/** Busca la imagen en IndexedDB; si está, la deja en memoria. */
async function readStored(key: string): Promise<void> {
  try {
    const row = await localDB.carImages.get(key)
    if (row) {
      memoryCache.set(key, row.dataUrl)
      lastImage = row.dataUrl
    }
  } catch {
    /* IndexedDB no disponible: se pinta de nuevo */
  }
}

function writeCache(key: string, dataUrl: string) {
  memoryCache.set(key, dataUrl)
  lastImage = dataUrl
  void (async () => {
    try {
      await localDB.carImages.put({ key, dataUrl, at: Date.now() })
      // Solo las últimas imágenes (no hace falta guardar todas)
      const n = await localDB.carImages.count()
      if (n > MAX_STORED) await localDB.carImages.bulkDelete(await localDB.carImages.orderBy('at').limit(n - MAX_STORED).primaryKeys())
    } catch {
      /* sin espacio o sin IndexedDB: se queda solo en memoria */
    }
  })()
}

export interface WheelInfo {
  min: number | null
  done: boolean
  highlight?: boolean
}

/** Coche visto desde arriba con las 4 ruedas: cada tarjeta lleva a escanear o corregir esa rueda. */
export default function CarDiagram({ wheels, linkTo }: { wheels: Record<TirePosition, WheelInfo>; linkTo: (p: TirePosition) => string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  // Color de cada rueda ya medida, como las tarjetas
  const colorKey = (['FL', 'FR', 'RL', 'RR'] as TirePosition[])
    .map((p) => (wheels[p].done ? LEVEL_STYLE[depthLevel(wheels[p].min)].fill : ''))
    .join('|')
  const tireColors = useMemo(() => {
    const out: Partial<Record<TirePosition, string>> = {}
    colorKey.split('|').forEach((c, i) => {
      if (c) out[(['FL', 'FR', 'RL', 'RR'] as TirePosition[])[i]] = c
    })
    return out
  }, [colorKey])
  const next = (['FL', 'FR', 'RL', 'RR'] as TirePosition[]).find((p) => wheels[p].highlight) ?? null

  // Tamaño del hueco del coche (la imagen se guarda para ese tamaño exacto)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const update = () => setSize({ w: Math.round(el.clientWidth), h: Math.round(el.clientHeight) })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const key = size ? `v3|${colorKey}|${next ?? '-'}|${size.w}x${size.h}@${window.devicePixelRatio}` : null
  const [, rerender] = useState(0)
  const cached = key ? readMemory(key) : null
  // Antes de pintar en 3D, mirar si la imagen ya está guardada en IndexedDB
  const [checked, setChecked] = useState<string | null>(null)
  useEffect(() => {
    if (!key || cached) return
    let alive = true
    void loadTopView() // por si hay que pintar: descargar ya el visor 3D
    readStored(key).then(() => {
      if (alive) setChecked(key)
    })
    return () => {
      alive = false
    }
  }, [key, cached])
  const onSnapshot = useCallback(
    (dataUrl: string) => {
      if (!key) return
      writeCache(key, dataUrl)
      rerender((n) => n + 1)
    },
    [key],
  )
  const shown = cached ?? lastImage // mientras se pinta la nueva, la anterior (nunca la silueta vieja)

  const card = (p: TirePosition) => {
    const w = wheels[p]
    const level = depthLevel(w.min)
    const warn = w.done && (level === 'change' || level === 'illegal')
    return (
      <Link
        to={linkTo(p)}
        className={`flex flex-col gap-1 rounded-xl p-2.5 text-rodi-dark no-underline ${warn ? 'bg-[#FFF1E8]' : 'bg-[#F4F4F2]'}`}
        style={{
          outline: warn ? `2px solid ${LEVEL_STYLE[level].fill}` : w.highlight ? '2px solid #2563EB' : 'none',
        }}
      >
        <span className="flex items-center justify-between text-[11px] font-bold tracking-wide text-[#5E5F63] uppercase">
          {t(`tireShort.${p}`)}
          {w.done && <Check size={14} strokeWidth={3} className="text-[#1B6B3A]" aria-label={t('scan.done')} />}
        </span>
        {w.done ? (
          <>
            <span className="text-[22px] leading-tight font-extrabold">
              {formatMm(w.min)} <span className="text-[13px] font-semibold">mm</span>
            </span>
            <LevelChip mm={w.min} small />
          </>
        ) : (
          <span className="py-2 text-sm font-semibold text-[#5E5F63]">{t('scan.tapToScan')}</span>
        )}
      </Link>
    )
  }

  return (
    <section aria-label={t('scan.fourTyres')} className="grid grid-cols-[minmax(0,1fr)_96px_minmax(0,1fr)] items-center gap-2 rounded-2xl bg-white p-3.5">
      {card('FL')}
      {/* Coche 3D visto desde arriba (morro arriba): las ruedas se pueden tocar igual que las tarjetas */}
      <div ref={box} aria-hidden="true" className="relative row-span-2 h-60 overflow-hidden">
        {shown ? (
          <img src={shown} alt="" draggable={false} className="car-top-img absolute inset-0 h-full w-full select-none" />
        ) : (
          <div className="absolute inset-0 grid place-items-center">
            <Loader2 className="animate-spin text-[#9A9B9D]" size={22} />
          </div>
        )}
        {/* Lienzo 3D oculto: solo existe hasta tener la imagen de este estado */}
        {key && !cached && checked === key && (
          <Suspense fallback={null}>
            <div className="pointer-events-none absolute inset-0 opacity-0">
              <CarTopView tireColors={tireColors} highlight={next} onSnapshot={onSnapshot} />
            </div>
          </Suspense>
        )}
        {size &&
          (['FL', 'FR', 'RL', 'RR'] as TirePosition[]).map((p) => {
            const pos = wheelScreenPos(p, size.w, size.h)
            return (
              <button
                key={p}
                type="button"
                tabIndex={-1}
                onClick={() => navigate(linkTo(p))}
                className="absolute h-11 w-9 -translate-x-1/2 -translate-y-1/2 rounded-lg"
                style={{ left: pos.left, top: pos.top }}
              />
            )
          })}
      </div>
      {card('FR')}
      {card('RL')}
      {card('RR')}
    </section>
  )
}
