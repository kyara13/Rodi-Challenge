# Coche 3D (esquema de las ruedas)

El coche 3D aparece en el esquema de las 4 ruedas. El vídeo 360° se queda como estaba (lista de daños, sin 3D).

- **Esquema de las 4 ruedas** (`/scan/tires` y `/scan/summary`): el coche visto desde arriba, con el morro hacia arriba,
  en el hueco entre las tarjetas, en "rayos X" (carrocería semitransparente, sin interior). Cada neumático lleva el color
  de su estado y la rueda que toca medir lleva un aro azul (`#2563EB`) con borde blanco, igual que el borde de su tarjeta. El azul no lo usa ningún nivel de desgaste (verde, ámbar, naranja, rojo, gris), así no se confunde con un estado; el zoom deja margen para que nada toque las tarjetas.
  Tocar una rueda abre su escaneo, igual que la tarjeta. Como la vista es fija, se pinta en 3D **una vez** por
  combinación de colores y se guarda como imagen (memoria + IndexedDB): al volver a la pantalla o al resumen el coche
  sale al instante y no se abre WebGL cada vez. Mientras se pinta una nueva se ve la anterior; la silueta vieja ya no se usa.
  El visor se precarga al empezar la revisión (`ScanLayout`).

## Archivos

| Archivo | Qué es |
|---|---|
| `presentation/web/public/models/car.glb` | El modelo (8,6 MB, ~23.000 triángulos, con interior y todas las texturas) |
| `presentation/web/src/three/carModel.tsx` | Común: carga el modelo, tinte de neumáticos, luz de estudio, caja de respaldo |
| `presentation/web/src/three/CarTopView.tsx` | Esquema de ruedas: vista desde arriba en rayos X, aro azul en la rueda siguiente; entrega la imagen |
| `presentation/web/src/three/topViewMath.ts` | Posición de las ruedas en esa vista (sin three.js, para los botones táctiles) |
| `presentation/web/src/components/scan/CarDiagram.tsx` | Las 4 tarjetas de ruedas con el coche 3D en medio |
| `presentation/web/src/config/zones.ts` | `CAR_MODEL` (archivo, posición) y puntos de cada zona sobre el coche, preparados para un futuro mapa de daños en 3D |
| `scripts/pack_car_glb.py` | Prepara `car.glb` a partir del `.glb` exportado de Blender |

El archivo de Blender, el FBX y las texturas originales **no van al repo** (están en el Drive del equipo).

## Convención de ejes (no cambiar sin recalcular `zones.ts`)

- glTF, metros, escala 1:1 · **+Y arriba** · el **frente mira a +Z**
- **Izquierda del vehículo (lado del conductor) = +X**. "Izquierda/derecha" siempre son las del coche, como habla el taller
- Origen en el centro del eje trasero, a nivel del suelo; `CAR_MODEL.offset` lo centra en la escena
- Ruedas como nodos separados: `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`

## La zona de cada daño

El campo `zone` llega de tres formas y `resolveZone()` las entiende todas (es · ca · en · fr · pt):

- clave del contrato: `rear_bumper_right`
- texto libre del vídeo (nivel 5): `"Paragolpes trasero, esquina derecha"`
- etiqueta del daño añadido a mano: `"Puerta delantera izq."`, `"Aile gauche"`…

Si no se puede saber el lado (p. ej. solo "Retrovisor" o "Llanta"), el daño **no se marca** en el 3D (mejor que marcarlo
en el lado equivocado) y el visor muestra "N daños sin ubicar en el 3D". Sigue saliendo en la lista y en el informe.

## Decisiones para que no dé problemas

- **Sin pérdida de calidad**: las texturas van en WebP sin pérdida (verificado píxel a píxel) → 13,8 MB → 8,6 MB
- **Funciona sin conexión** (app Android, wifi del taller): sin Draco ni HDRI descargados de internet; la luz de estudio
  se genera en el móvil con `Lightformer`
- **Se carga aparte** (`React.lazy`): se precarga al empezar la revisión y se pinta una sola vez por estado de las ruedas
- **Batería**: `frameloop="demand"` (solo pinta cuando se mueve), `dpr` máximo 2, sombra calculada una vez
- **Cristal**: se pinta como cristal tintado semitransparente en vez de "transmisión" (que obliga a pintar la escena dos veces)
- **Números por encima del coche, no de la app**: `zIndexRange` bajo para no tapar cabeceras ni menús;
  los números de la cara oculta se atenúan
- **Si el modelo falla al cargar**, se ve una caja gris en vez de romper la pantalla

## Cambiar el modelo

1. Exportar desde Blender a `.glb` (mismas convenciones de ejes y nombres de ruedas)
2. `python -m scripts.pack_car_glb export.glb presentation/web/public/models/car.glb`
3. Si cambia la forma del coche, recalcular los puntos de `zones.ts` (rayos desde fuera contra la chapa; `p` = punto + 3 cm por la normal)
