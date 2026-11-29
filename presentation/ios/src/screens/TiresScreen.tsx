import React, { useCallback } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import CarDiagramNative, { type WheelInfo } from '../components/CarDiagramNative'
import ScanHeaderNative from '../components/ScanHeaderNative'
import { POSITIONS, tireDepths, tireDone, tireSizeLabel, useScan } from '../store'
import { COLORS } from '../theme'
import type { ScreenRoute, TirePosition } from '../types'
import { haptic } from '../voice'

export interface TiresScreenProps {
  navigate?: (route: ScreenRoute) => void
}

const WHEEL_NAMES: Record<TirePosition, string> = {
  FL: 'Delantera izquierda',
  FR: 'Delantera derecha',
  RL: 'Trasera izquierda',
  RR: 'Trasera derecha',
}

function minDepth(values: (number | null | undefined)[]): number | null {
  const nums = values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
  return nums.length ? Math.min(...nums) : null
}

export function TiresScreen({ navigate: navProp }: TiresScreenProps = {}) {
  const scan = useScan() as ReturnType<typeof useScan> & {
    navigate?: (route: ScreenRoute) => void
  }
  const { draft } = scan
  const navigate = useCallback(
    (route: ScreenRoute) => {
      ;(navProp ?? scan.navigate)?.(route)
    },
    [navProp, scan.navigate],
  )

  const doneList = POSITIONS.filter((p) => tireDone(draft.tires[p]))
  const nextPos = POSITIONS.find((p) => !tireDone(draft.tires[p]))

  const wheels = Object.fromEntries(
    POSITIONS.map((p) => {
      const tr = draft.tires[p]
      const d = tireDepths(tr)
      return [
        p,
        {
          min: minDepth([d.inner, d.center, d.outer]),
          done: tireDone(tr),
          highlight: p === nextPos,
          sizeLabel: tireSizeLabel(tr),
        },
      ]
    }),
  ) as Record<TirePosition, WheelInfo>

  return (
    <View style={styles.screen}>
      <ScanHeaderNative
        back={{ name: 'plate' }}
        step="Paso 2 de 4"
        title="Neumáticos"
        navigate={navigate}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.topRow}>
          <Text style={styles.heading}>Toca una rueda</Text>
          <View style={styles.progressBadge}>
            <Text style={styles.progressBadgeText}>{doneList.length} de 4 hechas</Text>
          </View>
        </View>

        <CarDiagramNative
          wheels={wheels}
          onSelect={(position) => navigate({ name: 'tireScan', position })}
        />

        <View style={styles.protocolCard}>
          <Ionicons name="information-circle-outline" size={20} color={COLORS.dark} />
          <Text style={styles.protocolText}>
            Por rueda: foto rápida del flanco (medida y DOT) y, opcionalmente, medición del
            dibujo con moneda de 1 € en interior y exterior.
          </Text>
        </View>

        <View style={styles.ctaStack}>
          {nextPos ? (
            <>
              <Pressable
                onPress={() => {
                  haptic('tap')
                  navigate({ name: 'tireScan', position: nextPos })
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.primaryCta, pressed && styles.pressed]}
              >
                <Ionicons name="scan-outline" size={20} color={COLORS.dark} />
                <Text style={styles.primaryCtaText}>
                  Escanear: {WHEEL_NAMES[nextPos]}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  haptic('tap')
                  navigate({ name: 'summary' })
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.secondaryCta, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryCtaText}>
                  {doneList.length > 0
                    ? `Ir al resumen (faltan ${4 - doneList.length})`
                    : 'Ir al resumen de neumáticos'}
                </Text>
                <Ionicons name="arrow-forward" size={18} color={COLORS.dark} />
              </Pressable>
            </>
          ) : (
            <Pressable
              onPress={() => {
                haptic('tap')
                navigate({ name: 'summary' })
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryCta, pressed && styles.pressed]}
            >
              <Text style={styles.primaryCtaText}>Siguiente: Resumen de ruedas</Text>
              <Ionicons name="arrow-forward" size={20} color={COLORS.dark} />
            </Pressable>
          )}

          <Pressable
            onPress={() => {
              haptic('tap')
              navigate({ name: 'video' })
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.videoLinkBtn, pressed && styles.pressed]}
          >
            <Ionicons name="videocam-outline" size={18} color={COLORS.dark} />
            <Text style={styles.videoLinkText}>Ir directo a Vídeo 360°</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  )
}

export default TiresScreen

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  heading: {
    color: COLORS.dark,
    fontSize: 22,
    fontWeight: '800',
  },
  progressBadge: {
    backgroundColor: COLORS.card,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  progressBadgeText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  protocolCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  protocolText: {
    flex: 1,
    color: '#3F4044',
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
  },
  ctaStack: {
    marginTop: 'auto',
    paddingTop: 8,
    gap: 10,
  },
  primaryCta: {
    height: 56,
    borderRadius: 16,
    backgroundColor: COLORS.yellow,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryCtaText: {
    color: COLORS.dark,
    fontSize: 17,
    fontWeight: '800',
  },
  secondaryCta: {
    height: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    backgroundColor: COLORS.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryCtaText: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '800',
  },
  videoLinkBtn: {
    height: 44,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  videoLinkText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  pressed: {
    opacity: 0.76,
  },
})
