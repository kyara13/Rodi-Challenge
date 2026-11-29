import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, depthStatus, formatMm } from '../theme'
import type { ScreenRoute, TireDraft, TirePosition } from '../types'
import { POSITIONS, tireDepths, tireDone, tireSizeLabel, useScan } from '../store'
import { haptic } from '../voice'

export interface WheelInfo {
  min: number | null
  done: boolean
  highlight?: boolean
  sizeLabel?: string | null
}

export interface CarDiagramNativeProps {
  wheels?: Record<TirePosition, WheelInfo>
  tires?: Record<TirePosition, TireDraft>
  highlightPosition?: TirePosition | null
  onSelect?: (position: TirePosition) => void
  onPressWheel?: (position: TirePosition) => void
  onPress?: (position: TirePosition) => void
}

const SHORT_LABELS: Record<TirePosition, string> = {
  FL: 'Del. izq.',
  FR: 'Del. dcha.',
  RL: 'Tras. izq.',
  RR: 'Tras. dcha.',
}

const STATUS_CHIP: Record<
  ReturnType<typeof depthStatus>,
  { label: string; bg: string; fg: string; border: string }
> = {
  illegal: {
    label: 'Ilegal (<1,6)',
    bg: COLORS.dangerBg,
    fg: COLORS.dangerFg,
    border: COLORS.dangerSolid,
  },
  replace: {
    label: 'Cambiar',
    bg: COLORS.replaceBg,
    fg: COLORS.replaceFg,
    border: '#E8590C',
  },
  watch: {
    label: 'Vigilar',
    bg: COLORS.warnBg,
    fg: COLORS.warnFg,
    border: COLORS.warnSolid,
  },
  ok: {
    label: 'Correcto',
    bg: COLORS.okBg,
    fg: COLORS.okFg,
    border: COLORS.okSolid,
  },
  none: {
    label: 'Sin medir',
    bg: '#EDEDEA',
    fg: COLORS.muted,
    border: COLORS.borderStrong,
  },
}

function calcMinDepth(values: (number | null | undefined)[]): number | null {
  const nums = values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
  return nums.length ? Math.min(...nums) : null
}

export function CarDiagramNative({
  wheels: wheelsProp,
  tires: tiresProp,
  highlightPosition,
  onSelect,
  onPressWheel,
  onPress,
}: CarDiagramNativeProps) {
  const scan = useScan() as ReturnType<typeof useScan> & {
    navigate?: (route: ScreenRoute) => void
  }

  const sourceTires = tiresProp ?? scan.draft.tires
  const firstPending = POSITIONS.find((p) => !tireDone(sourceTires[p]))

  const wheels: Record<TirePosition, WheelInfo> =
    wheelsProp ??
    (Object.fromEntries(
      POSITIONS.map((p) => {
        const tr = sourceTires[p]
        const d = tireDepths(tr)
        return [
          p,
          {
            min: calcMinDepth([d.inner, d.center, d.outer]),
            done: tireDone(tr),
            highlight: highlightPosition !== undefined ? p === highlightPosition : p === firstPending,
            sizeLabel: tireSizeLabel(tr),
          },
        ]
      }),
    ) as Record<TirePosition, WheelInfo>)

  const handleSelect = (pos: TirePosition) => {
    haptic('tap')
    const cb = onSelect ?? onPressWheel ?? onPress
    if (cb) {
      cb(pos)
    } else {
      scan.navigate?.({ name: 'tireScan', position: pos })
    }
  }

  const renderCard = (pos: TirePosition) => {
    const w = wheels[pos]
    const status = depthStatus(w.min)
    const isWarn = w.done && (status === 'illegal' || status === 'replace')
    const chip = STATUS_CHIP[status]

    return (
      <Pressable
        key={pos}
        onPress={() => handleSelect(pos)}
        accessibilityRole="button"
        accessibilityLabel={`Rueda ${SHORT_LABELS[pos]}`}
        style={({ pressed }) => [
          styles.wheelCard,
          isWarn && {
            backgroundColor: '#FFF1E8',
            borderColor: chip.border,
            borderWidth: 2,
          },
          !isWarn && w.highlight && {
            borderColor: COLORS.dark,
            borderWidth: 2,
            backgroundColor: '#FFFEF5',
          },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.posLabel}>{SHORT_LABELS[pos]}</Text>
          {w.done ? (
            <Ionicons name="checkmark-circle" size={16} color={COLORS.okFg} />
          ) : w.highlight ? (
            <View style={styles.activeDot} />
          ) : null}
        </View>

        {w.done ? (
          w.min !== null ? (
            <View style={styles.cardBody}>
              <Text style={styles.mmValue}>
                {formatMm(w.min)} <Text style={styles.mmUnit}>mm</Text>
              </Text>
              <View style={[styles.chip, { backgroundColor: chip.bg }]}>
                <Text style={[styles.chipText, { color: chip.fg }]}>{chip.label}</Text>
              </View>
            </View>
          ) : (
            <View style={styles.cardBody}>
              <Text style={styles.sizeValue} numberOfLines={1}>
                {w.sizeLabel || 'OK'}
              </Text>
              <View style={[styles.chip, { backgroundColor: COLORS.okBg }]}>
                <Text style={[styles.chipText, { color: COLORS.okFg }]}>✓ Flanco leído</Text>
              </View>
            </View>
          )
        ) : (
          <View style={styles.emptyBody}>
            <Text style={styles.tapText}>Escanear</Text>
            <Ionicons name="chevron-forward" size={14} color={COLORS.muted} />
          </View>
        )}
      </Pressable>
    )
  }

  return (
    <View style={styles.container}>
      <View style={styles.sideCol}>
        {renderCard('FL')}
        {renderCard('RL')}
      </View>

      <View style={styles.carCenter} pointerEvents="none">
        <Svg width={80} height={198} viewBox="0 0 80 198">
          {/* 4 Wheel Ticks */}
          <Rect x={3} y={26} width={7} height={30} rx={3.5} fill={COLORS.dark} />
          <Rect x={70} y={26} width={7} height={30} rx={3.5} fill={COLORS.dark} />
          <Rect x={3} y={140} width={7} height={30} rx={3.5} fill={COLORS.dark} />
          <Rect x={70} y={140} width={7} height={30} rx={3.5} fill={COLORS.dark} />

          {/* Side Mirrors */}
          <Path d="M10 56 L4 52 L5 61 L10 62 Z" fill={COLORS.borderStrong} />
          <Path d="M70 56 L76 52 L75 61 L70 62 Z" fill={COLORS.borderStrong} />

          {/* Car Body */}
          <Rect
            x={10}
            y={8}
            width={60}
            height={182}
            rx={24}
            fill={COLORS.bg}
            stroke={COLORS.borderStrong}
            strokeWidth={2}
          />

          {/* Headlight Accents */}
          <Path d="M18 11 Q24 9 30 11" stroke={COLORS.yellow} strokeWidth={3.5} strokeLinecap="round" />
          <Path d="M50 11 Q56 9 62 11" stroke={COLORS.yellow} strokeWidth={3.5} strokeLinecap="round" />

          {/* Front Windshield */}
          <Path
            d="M17 52 Q40 44 63 52 L59 74 Q40 70 21 74 Z"
            fill="#DDE3EA"
          />

          {/* Roof Panel */}
          <Rect x={20} y={77} width={40} height={54} rx={8} fill="#EAECEF" />

          {/* Rear Window */}
          <Path
            d="M21 135 Q40 138 59 135 L62 154 Q40 160 18 154 Z"
            fill="#DDE3EA"
          />

          {/* Taillight Accents */}
          <Path d="M19 186 Q25 188 31 187" stroke={COLORS.dangerSolid} strokeWidth={2.5} strokeLinecap="round" />
          <Path d="M49 187 Q55 188 61 186" stroke={COLORS.dangerSolid} strokeWidth={2.5} strokeLinecap="round" />
        </Svg>
      </View>

      <View style={styles.sideCol}>
        {renderCard('FR')}
        {renderCard('RR')}
      </View>
    </View>
  )
}

export default CarDiagramNative

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sideCol: {
    flex: 1,
    gap: 10,
  },
  carCenter: {
    width: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelCard: {
    minHeight: 94,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    padding: 10,
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  pressed: {
    opacity: 0.78,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  posLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.yellow,
  },
  cardBody: {
    gap: 4,
    marginTop: 4,
  },
  mmValue: {
    color: COLORS.dark,
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  mmUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.muted,
  },
  sizeValue: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  emptyBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 10,
  },
  tapText: {
    color: COLORS.muted,
    fontSize: 14,
    fontWeight: '700',
  },
})
