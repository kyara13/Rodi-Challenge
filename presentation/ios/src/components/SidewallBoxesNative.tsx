import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { api } from '../api'
import { COLORS } from '../theme'
import type { DotInfo, Sidewall } from '../types'

export interface SidewallBoxesNativeProps {
  spec: Sidewall | null | undefined
  onChange: (spec: Sidewall) => void
}

interface Fields {
  width: string
  aspect: string
  construction: string
  rim: string
  load: string
  speed: string
  dot: string
  brand: string
  model: string
}

function fromSpec(s: Sidewall | null | undefined): Fields {
  return {
    width: s?.width_mm?.toString() ?? '',
    aspect: s?.aspect_ratio?.toString() ?? '',
    construction: s?.construction ?? '',
    rim: s?.rim_inches?.toString() ?? '',
    load: s?.load_index?.toString() ?? '',
    speed: s?.speed_rating ?? '',
    dot:
      s?.dot && typeof s.dot.week === 'number' && typeof s.dot.year === 'number'
        ? `${String(s.dot.week).padStart(2, '0')}${String(s.dot.year % 100).padStart(2, '0')}`
        : '',
    brand: s?.brand ?? '',
    model: s?.model ?? '',
  }
}

function isValidDot(dot: string): boolean {
  if (dot === '') return true
  if (!/^\d{4}$/.test(dot)) return false
  const week = Number(dot.slice(0, 2))
  return week >= 1 && week <= 53
}

function parsePosInt(v: string): number | null {
  const s = v.trim()
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null
}

function parseLocalDot(code: string): DotInfo | null {
  if (!/^\d{4}$/.test(code)) return null
  const week = Number(code.slice(0, 2))
  if (week < 1 || week > 53) return null
  const yy = Number(code.slice(2, 4))
  const curYear = new Date().getFullYear()
  const year = 2000 + yy <= curYear + 1 ? 2000 + yy : 1900 + yy
  const madeMs = new Date(year, 0, 1 + (week - 1) * 7).getTime()
  const age_years = Math.max(
    0,
    Math.round(((Date.now() - madeMs) / (365.25 * 86_400_000)) * 10) / 10,
  )
  return { week, year, age_years }
}

function buildRawCode(next: Fields, dotOk: boolean): string {
  const w = next.width.trim()
  const a = next.aspect.trim()
  const sizePart = w && a ? `${w}/${a}` : w || (a ? `/${a}` : '')
  const cons = next.construction.trim().toUpperCase()
  const r = next.rim.trim()
  const rimPart = r ? `${cons || 'R'}${r}` : cons
  const loadSpeed = `${next.load.trim()}${next.speed.trim().toUpperCase()}`
  const dotPart = dotOk && next.dot.trim() ? `DOT ${next.dot.trim()}` : ''
  return [sizePart, rimPart, loadSpeed, dotPart].filter(Boolean).join(' ')
}

function normalizeAgeStatus(
  raw: string | null | undefined,
  dot: DotInfo | null,
): Sidewall['age_status'] {
  if (raw === 'sustituir' || raw === 'cambiar') return 'sustituir'
  if (raw === 'revisar') return 'revisar'
  if (raw === 'ok') return 'ok'
  const age = dot?.age_years
  if (typeof age === 'number') {
    if (age >= 10) return 'sustituir'
    if (age >= 6) return 'revisar'
  }
  return 'ok'
}

function buildSidewall(
  next: Fields,
  base: Sidewall | null | undefined,
  decoded: Sidewall | null,
  fullSizeDecoded = false,
): Sidewall {
  const dotCode = next.dot.trim()
  const dotOk = isValidDot(dotCode)
  const raw = buildRawCode(next, dotOk)
  const width_mm = parsePosInt(next.width)
  const aspect_ratio = parsePosInt(next.aspect)
  const construction =
    next.construction.trim().toUpperCase() || (next.rim.trim() ? 'R' : null)
  const rim_inches = parsePosInt(next.rim)
  const load_index = parsePosInt(next.load)
  const speed_rating = next.speed.trim().toUpperCase() || null
  const brand = next.brand.trim() || null
  const model = next.model.trim() || null

  const load_kg =
    load_index !== null
      ? (decoded?.load_kg ?? (load_index === base?.load_index ? base?.load_kg ?? null : null))
      : null
  const speed_kmh = speed_rating
    ? (decoded?.speed_kmh ??
        (speed_rating === base?.speed_rating ? base?.speed_kmh ?? null : null))
    : null
  const dot = dotOk && dotCode ? (decoded?.dot ?? parseLocalDot(dotCode)) : null
  const age_status: Sidewall['age_status'] =
    dotOk && dotCode ? normalizeAgeStatus(decoded?.age_status, dot) : 'ok'

  return {
    ...(base ?? { element: 'tire_sidewall', confidence: 0, notes: [] }),
    element: 'tire_sidewall',
    raw_text: raw || null,
    width_mm,
    aspect_ratio,
    construction,
    rim_inches,
    load_index,
    load_kg,
    speed_rating,
    speed_kmh,
    dot,
    age_status,
    brand,
    model,
    image: base?.image ?? null,
    confidence: base?.image ? base.confidence || 0.8 : raw || brand ? 1 : 0,
    notes: fullSizeDecoded
      ? (decoded?.notes?.filter((n) => n !== 'texto vacío') ?? [])
      : (base?.notes?.filter((n) => n !== 'texto vacío') ?? []),
  }
}

export function SidewallBoxesNative({ spec, onChange }: SidewallBoxesNativeProps) {
  const [f, setF] = useState<Fields>(() => fromSpec(spec))
  const [dotError, setDotError] = useState(false)

  const fRef = useRef<Fields>(f)
  const specRef = useRef<Sidewall | null | undefined>(spec)
  specRef.current = spec
  const lastEmittedRef = useRef<Sidewall | null | undefined>(spec)
  const seqRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  // Only sync from parent when `spec` changes externally (e.g. VLM photo read or wheel switch),
  // NEVER self-erase partial manual edits!
  useEffect(() => {
    if (spec === lastEmittedRef.current) return
    lastEmittedRef.current = spec
    const next = fromSpec(spec)
    fRef.current = next
    setF(next)
    setDotError(false)
  }, [spec])

  async function enrichFromBackend(next: Fields, mySeq: number) {
    const dotCode = next.dot.trim()
    const dotOk = isValidDot(dotCode)
    const hasFullSize = Boolean(next.width.trim() && next.aspect.trim() && next.rim.trim())
    const hasExtra = Boolean((dotOk && dotCode) || next.load.trim() || next.speed.trim())
    if (!hasFullSize && !hasExtra) return

    const query = hasFullSize
      ? buildRawCode(next, dotOk)
      : [
          '205/55 R16',
          `${next.load.trim()}${next.speed.trim().toUpperCase()}`,
          dotOk && dotCode ? `DOT ${dotCode}` : '',
        ]
          .filter(Boolean)
          .join(' ')

    try {
      const decoded = await api.sidewallText(query)
      if (!mountedRef.current || seqRef.current !== mySeq) return
      const enriched = buildSidewall(fRef.current, specRef.current, decoded, hasFullSize)
      lastEmittedRef.current = enriched
      onChange(enriched)
    } catch {
      // Offline or unparsed: keep local parsed values intact
    }
  }

  function handleFieldChange(key: keyof Fields, rawVal: string) {
    const value =
      key === 'construction' || key === 'speed' ? rawVal.toUpperCase() : rawVal
    const next = { ...fRef.current, [key]: value }
    fRef.current = next
    const mySeq = ++seqRef.current
    setF(next)

    if (key === 'dot' && dotError && isValidDot(value.trim())) {
      setDotError(false)
    }

    const immediate = buildSidewall(next, specRef.current, null)
    lastEmittedRef.current = immediate
    onChange(immediate)

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      void enrichFromBackend(fRef.current, mySeq)
    }, 350)
  }

  function handleBlur() {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const cur = fRef.current
    const dotOk = isValidDot(cur.dot.trim())
    setDotError(!dotOk)
    const mySeq = ++seqRef.current
    const immediate = buildSidewall(cur, specRef.current, null)
    lastEmittedRef.current = immediate
    onChange(immediate)
    void enrichFromBackend(cur, mySeq)
  }

  const renderBox = (
    key: keyof Fields,
    label: string,
    opts: {
      numeric?: boolean
      placeholder: string
      maxLength?: number
      flex?: number
      alignLeft?: boolean
    },
  ) => {
    const isDot = key === 'dot'
    return (
      <View style={[styles.boxWrap, { flex: opts.flex ?? 1 }]}>
        <Text style={styles.boxLabel} numberOfLines={1}>
          {label}
        </Text>
        <TextInput
          value={f[key]}
          onChangeText={(val) => handleFieldChange(key, val)}
          onBlur={handleBlur}
          placeholder={opts.placeholder}
          placeholderTextColor="#A5A6AA"
          keyboardType={opts.numeric ? 'number-pad' : 'default'}
          autoCapitalize={opts.alignLeft ? 'words' : 'characters'}
          autoCorrect={false}
          maxLength={opts.maxLength}
          style={[
            styles.boxInput,
            opts.alignLeft && styles.boxInputLeft,
            isDot && (dotError ? styles.dotInputError : styles.dotInputHighlight),
          ]}
        />
      </View>
    )
  }

  const madeLabel =
    spec?.dot && spec.dot.week && spec.dot.year
      ? `S${String(spec.dot.week).padStart(2, '0')}/${spec.dot.year}${
          typeof spec.dot.age_years === 'number' ? ` · ${spec.dot.age_years}a` : ''
        }`
      : '—'

  return (
    <View style={styles.root}>
      {/* Row 1: 205 / 55 R 16 */}
      <View style={styles.row}>
        {renderBox('width', 'Ancho', { numeric: true, placeholder: '205', maxLength: 3 })}
        {renderBox('aspect', 'Perfil', { numeric: true, placeholder: '55', maxLength: 2 })}
        {renderBox('construction', 'R', { placeholder: 'R', maxLength: 2, flex: 0.75 })}
        {renderBox('rim', 'Llanta', { numeric: true, placeholder: '16', maxLength: 2 })}
      </View>

      {/* Row 2: 91 V DOT 3423 */}
      <View style={styles.row}>
        {renderBox('load', 'Carga', { numeric: true, placeholder: '91', maxLength: 3 })}
        {renderBox('speed', 'Vel.', { placeholder: 'V', maxLength: 2, flex: 0.85 })}
        {renderBox('dot', 'DOT (sem+año)', {
          numeric: true,
          placeholder: '3423',
          maxLength: 4,
          flex: 1.9,
        })}
      </View>

      {/* Row 3: Brand + Model */}
      <View style={styles.row}>
        {renderBox('brand', 'Marca', { placeholder: 'Michelin', alignLeft: true })}
        {renderBox('model', 'Modelo', { placeholder: 'Primacy 4', alignLeft: true })}
      </View>

      {/* Decoded Specs Strip */}
      <View style={styles.decodedRow}>
        <View style={styles.decodedPill}>
          <Text style={styles.decodedLabel}>CARGA MÁX.</Text>
          <Text style={styles.decodedValue}>{spec?.load_kg ? `${spec.load_kg} kg` : '—'}</Text>
        </View>
        <View style={styles.decodedPill}>
          <Text style={styles.decodedLabel}>VEL. MÁX.</Text>
          <Text style={styles.decodedValue}>
            {spec?.speed_kmh ? `${spec.speed_kmh} km/h` : '—'}
          </Text>
        </View>
        <View style={styles.decodedPill}>
          <Text style={styles.decodedLabel}>FABRICADO</Text>
          <Text style={styles.decodedValue} numberOfLines={1}>
            {madeLabel}
          </Text>
        </View>
      </View>

      <Text style={[styles.dotHint, dotError && styles.dotHintError]}>
        {dotError
          ? 'DOT no válido: usa 4 cifras con semana 01-53 (ej. 3423).'
          : 'DOT: 4 últimas cifras (semana + año, ej. 3423 = sem. 34 de 2023).'}
      </Text>
    </View>
  )
}

export default SidewallBoxesNative

const styles = StyleSheet.create({
  root: {
    gap: 10,
  },
  row: {
    flexDirection: 'row',
    gap: 8,
  },
  boxWrap: {
    gap: 4,
  },
  boxLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  boxInput: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 8,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.dark,
    fontVariant: ['tabular-nums'],
  },
  boxInputLeft: {
    textAlign: 'left',
    paddingHorizontal: 10,
    fontSize: 15,
    fontWeight: '700',
  },
  dotInputHighlight: {
    borderColor: COLORS.warnSolid,
    backgroundColor: '#FFFBEB',
  },
  dotInputError: {
    borderColor: COLORS.dangerSolid,
    backgroundColor: COLORS.dangerBg,
  },
  decodedRow: {
    flexDirection: 'row',
    gap: 8,
  },
  decodedPill: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
  },
  decodedLabel: {
    color: COLORS.muted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  decodedValue: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '800',
  },
  dotHint: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 16,
  },
  dotHintError: {
    color: COLORS.dangerFg,
    fontWeight: '700',
  },
})
