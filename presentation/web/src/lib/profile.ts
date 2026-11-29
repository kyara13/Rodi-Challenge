/** Perfil del mecánico (se guarda en el propio teléfono). */
export interface Profile {
  firstName: string
  lastName: string
  workshop: string
  photo: string // foto de perfil como data URL (vacío = iniciales)
}

const KEY = 'rodi-profile'

export const EMPTY_PROFILE: Profile = { firstName: '', lastName: '', workshop: '', photo: '' }

export function getProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...EMPTY_PROFILE, ...JSON.parse(raw) }
  } catch {
    /* perfil corrupto: se empieza de cero */
  }
  // Versiones anteriores solo guardaban "mechanic" con el nombre completo
  const old = (localStorage.getItem('mechanic') ?? '').trim()
  const cut = old.indexOf(' ')
  return cut < 0 ? { ...EMPTY_PROFILE, firstName: old } : { ...EMPTY_PROFILE, firstName: old.slice(0, cut), lastName: old.slice(cut + 1) }
}

export function fullName(p: Profile) {
  return `${p.firstName.trim()} ${p.lastName.trim()}`.trim()
}

export function initials(p: Profile) {
  return `${p.firstName.trim().charAt(0)}${p.lastName.trim().charAt(0)}`.toUpperCase()
}

export function saveProfile(patch: Partial<Profile>): Profile {
  const next = { ...getProfile(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  localStorage.setItem('mechanic', fullName(next)) // el nombre que ya usa la revisión
  return next
}

export function clearProfile() {
  localStorage.removeItem(KEY)
  localStorage.removeItem('mechanic')
}

/** Reduce la foto a 256 px para que quepa sin problemas en el almacenamiento del móvil. */
export function resizePhoto(file: File, size = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const side = Math.min(img.width, img.height)
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('image'))
    }
    img.src = url
  })
}
