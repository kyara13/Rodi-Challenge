// Coche 3D (public/models/car.glb) y posición de cada zona de daño sobre él.
//
// Convención del modelo (glTF, metros, escala 1:1):
//   +Y arriba · el frente mira a +Z · el lado IZQUIERDO del vehículo (conductor) está en +X
//   origen en el centro del eje trasero, a nivel del suelo → el coche va de z = -1.19 (trasera) a z = 4.06 (morro)
// "Izquierda" y "derecha" son siempre las del vehículo (como habla el taller), no las de quien mira la pantalla.
//
// Los puntos se calcularon lanzando rayos contra el modelo en Blender: `p` está 3 cm por fuera de la chapa
// y `n` es la normal de la superficie (sirve para ocultar el número cuando esa cara no mira a la cámara).
// Si se cambia el modelo, hay que volver a calcularlos (ver docs/modelo-3d.md).

export const CAR_MODEL = {
  url: '/models/car.glb',
  /** Desplazamiento que centra el coche en el origen de la escena (mitad de su largo). */
  offset: [0, 0, -1.435] as [number, number, number],
}

type Vec3 = [number, number, number]

export const ZONE_POINTS = {
  front_bumper_left: { p: [0.626, 0.548, 3.973], n: [0.2, -0.08, 0.98] },
  front_bumper_center: { p: [0.0, 0.62, 3.986], n: [0.0, 0.0, 1.0] },
  front_bumper_right: { p: [-0.626, 0.548, 3.973], n: [-0.2, -0.08, 0.98] },
  grille: { p: [0.0, 0.97, 3.982], n: [0.0, 0.0, 1.0] },
  hood: { p: [0.0, 1.28, 3.105], n: [0.01, 0.99, 0.15] },
  roof: { p: [0.0, 1.858, 1.25], n: [0.02, 1.0, 0.0] },
  windshield: { p: [0.0, 1.473, 2.405], n: [0.03, 0.76, 0.65] },
  rear_window: { p: [0.0, 1.523, 0.491], n: [0.0, 0.09, -1.0] },
  front_door_left: { p: [0.972, 0.951, 1.98], n: [1.0, 0.04, 0.0] },
  rear_door_left: { p: [0.972, 0.951, 1.08], n: [1.0, 0.04, 0.0] },
  front_door_right: { p: [-0.972, 0.951, 1.98], n: [-1.0, 0.04, 0.0] },
  rear_door_right: { p: [-0.972, 0.951, 1.08], n: [-1.0, 0.04, 0.0] },
  front_fender_left: { p: [0.968, 0.982, 3.25], n: [1.0, 0.05, 0.0] },
  front_fender_right: { p: [-0.968, 0.982, 3.25], n: [-1.0, 0.05, 0.0] },
  rear_fender_left: { p: [0.969, 1.001, -0.45], n: [1.0, 0.03, 0.01] },
  rear_fender_right: { p: [-0.969, 1.001, -0.45], n: [-1.0, 0.03, 0.02] },
  sill_left: { p: [0.996, 0.417, 1.5], n: [0.82, 0.57, 0.0] },
  sill_right: { p: [-0.996, 0.417, 1.5], n: [-0.82, 0.57, 0.0] },
  tailgate: { p: [0.0, 0.98, -1.222], n: [0.0, 0.0, -1.0] },
  rear_bumper_left: { p: [0.6, 0.53, -1.285], n: [0.0, 0.0, -1.0] },
  rear_bumper_center: { p: [0.0, 0.63, -1.277], n: [0.0, 0.32, -0.95] },
  rear_bumper_right: { p: [-0.6, 0.53, -1.285], n: [0.0, 0.0, -1.0] },
  mirror_left: { p: [1.199, 1.341, 2.307], n: [0.82, 0.03, 0.57] },
  mirror_right: { p: [-1.199, 1.341, 2.307], n: [-0.82, 0.03, 0.57] },
  rim_FL: { p: [0.939, 0.382, 3.095], n: [1.0, 0.0, 0.0] },
  rim_FR: { p: [-0.939, 0.382, 3.095], n: [-1.0, 0.0, 0.0] },
  rim_RL: { p: [0.937, 0.382, 0.0], n: [1.0, 0.0, 0.0] },
  rim_RR: { p: [-0.937, 0.382, 0.0], n: [-1.0, 0.0, 0.0] },
  headlight_left: { p: [0.704, 0.974, 3.887], n: [0.79, 0.14, 0.59] },
  headlight_right: { p: [-0.704, 0.974, 3.887], n: [-0.79, 0.14, 0.59] },
  taillight_left: { p: [0.887, 1.001, -1.21], n: [0.25, 0.04, -0.97] },
  taillight_right: { p: [-0.887, 1.001, -1.21], n: [-0.25, 0.04, -0.97] },
} satisfies Record<string, { p: Vec3; n: Vec3 }>

export type ZoneKey = keyof typeof ZONE_POINTS

/** Compatibilidad con el código antiguo: zona → posición [x, y, z] (sin el desplazamiento CAR_MODEL.offset). */
export const ZONES: Record<string, Vec3> = Object.fromEntries(
  Object.entries(ZONE_POINTS).map(([k, v]) => [k, v.p as Vec3]),
)

// ---------------------------------------------------------------------------------------------
// El campo `zone` de un daño NO siempre es una de las claves de arriba:
//   · el vídeo 360° (nivel 5) devuelve texto libre en español: "Paragolpes trasero, esquina derecha"
//   · el daño añadido a mano guarda la etiqueta traducida: "Puerta delantera izq.", "Aile gauche"…
//   · el contrato y los mocks usan la clave: "rear_bumper_right"
// resolveZone() convierte cualquiera de esas formas (es · ca · en · fr · pt) en una ZoneKey,
// o devuelve null si no se puede ubicar con seguridad (mejor no marcar que marcar en el lado equivocado).
// ---------------------------------------------------------------------------------------------

const words = (s: string) => new Set(s.split(' '))

const FRONT = words('delantero delantera delanteros delanteras frontal front davanter davantera davanters davanteres avant dianteiro dianteira dianteiros dianteiras anterior')
const REAR = words('trasero trasera traseros traseras rear back darrere posterior arriere traseiro traseira traseiros traseiras')
const LEFT = words('izquierda izquierdo izquierdas izquierdos izq izqda izdo izda left lh esquerra esquerre esquerda esquerdo gauche conductor')
const RIGHT = words('derecha derecho derechas derechos dcha dcho dch right rh dreta dret direita direito droite droit copiloto acompanante')
const CENTER = words('centro central centre center middle medio milieu meio')

const PARTS: [part: string, set: Set<string>][] = [
  ['mirror', words('retrovisor retrovisores espejo espejos mirror mirrors retroviseur retroviseurs')],
  ['rim', words('llanta llantas rueda ruedas tapacubos embellecedor rim rims wheel wheels hubcap jante jantes roda rodas roue roues')],
  ['taillight', words('piloto pilotos taillight taillights taillamp pilot pilots feu feux farolim farolins')],
  ['headlight', words('faro faros optica opticas headlight headlights headlamp far fars phare phares farol farois')],
  ['tailgate', words('porton maletero baul tailgate trunk boot hayon coffre mala bagageira bagagens')],
  ['bed', words('caja batea bed')],
  ['windshield', words('parabrisas parabrisa windshield windscreen brise brisas')],
  ['glass', words('luna lunas luneta cristal cristales ventanilla ventanillas glass window windows vitre vitres vidro vidros finestra')],
  ['bumper', words('paragolpes parachoques bumper bumpers chocs choques paraxocs xocs defensa')],
  ['door', words('puerta puertas door doors porta portes porte portas portiere')],
  ['handle', words('maneta manilla tirador handle poignee puxador')],
  ['fender', words('aleta aletas fender fenders wing wings quarter aile ailes guardabarros lamas guardalamas paralama')],
  ['hood', words('capo bonnet hood capot')],
  ['roof', words('techo roof sostre toit tejadilho teto')],
  ['grille', words('rejilla calandra parrilla grille grill reixa')],
  ['sill', words('estribo estribos talonera taloneras faldon faldones bajos sill sills step marchepied soleira')],
]

function tokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

export function resolveZone(zone: string | null | undefined): ZoneKey | null {
  if (!zone) return null
  const raw = zone.trim()
  if (raw in ZONE_POINTS) return raw as ZoneKey

  const tk = tokens(raw)
  const has = (set: Set<string>) => tk.some((t) => set.has(t))
  const front = has(FRONT), rear = has(REAR), left = has(LEFT), right = has(RIGHT), center = has(CENTER)
  const side = left && !right ? 'left' : right && !left ? 'right' : null
  const part = PARTS.find(([, set]) => has(set))?.[0]
  // Rueda por código: "rim_FL", "rueda FL"…
  const code = tk.find((t) => ['fl', 'fr', 'rl', 'rr'].includes(t))?.toUpperCase()

  switch (part) {
    case 'mirror':
      return side ? `mirror_${side}` : null
    case 'rim': {
      if (code) return `rim_${code}` as ZoneKey
      if (!side || front === rear) return null
      return `rim_${front ? 'F' : 'R'}${side === 'left' ? 'L' : 'R'}` as ZoneKey
    }
    case 'taillight':
      if (front && !rear) return side ? `headlight_${side}` : null // "feux avant"
      return side ? `taillight_${side}` : null
    case 'headlight':
      if (rear && !front) return side ? `taillight_${side}` : null // "óptica trasera"
      return side ? `headlight_${side}` : null
    case 'tailgate':
      return 'tailgate'
    case 'bed':
      return side ? `rear_fender_${side}` : 'tailgate'
    case 'windshield':
      return rear && !front ? 'rear_window' : 'windshield'
    case 'glass':
      if (side) return `${rear && !front ? 'rear' : 'front'}_door_${side}` // ventanilla lateral
      return rear && !front ? 'rear_window' : 'windshield'
    case 'bumper': {
      if (front === rear) return null // "Paragolpes" sin decir cuál
      const end = front ? 'front' : 'rear'
      return `${end}_bumper_${side && !center ? side : 'center'}`
    }
    case 'door':
    case 'handle':
      return side ? `${rear && !front ? 'rear' : 'front'}_door_${side}` : null
    case 'fender':
      return side ? `${rear && !front ? 'rear' : 'front'}_fender_${side}` : null
    case 'hood':
      return 'hood'
    case 'roof':
      return 'roof'
    case 'grille':
      return 'grille'
    case 'sill':
      return side ? `sill_${side}` : null
    default:
      return null
  }
}
