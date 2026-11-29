export const COLORS = {
  yellow: '#F6D000',
  dark: '#232427',
  header: '#36373B',
  bg: '#F4F4F2',
  card: '#FFFFFF',
  border: '#E4E4E0',
  borderStrong: '#C9CACD',
  muted: '#5E5F63',
  text: '#232427',
  okBg: '#E3F4EA',
  okFg: '#1B6B3A',
  okSolid: '#2F9E44',
  warnBg: '#FFF4C2',
  warnFg: '#7A5B00',
  warnSolid: '#E0A100',
  replaceBg: '#FFE4D3',
  replaceFg: '#A63E00',
  dangerBg: '#FDE8E8',
  dangerFg: '#A11D1D',
  dangerSolid: '#C92A2A',
  infoBg: '#E6EEFB',
  infoFg: '#1F4E9C',
} as const

export function formatMm(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  return v.toFixed(1).replace('.', ',')
}

export function formatEur(v: number | null | undefined): string {
  const n = typeof v === 'number' && !Number.isNaN(v) ? v : 0
  return `${n.toFixed(2).replace('.', ',')} €`
}

export function depthStatus(mm: number | null | undefined): 'illegal' | 'replace' | 'watch' | 'ok' | 'none' {
  if (mm === null || mm === undefined || Number.isNaN(mm)) return 'none'
  if (mm < 1.6) return 'illegal'
  if (mm < 3.0) return 'replace'
  if (mm < 4.0) return 'watch'
  return 'ok'
}
