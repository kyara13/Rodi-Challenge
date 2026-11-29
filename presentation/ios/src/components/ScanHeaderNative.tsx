import React, { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { COLORS } from '../theme'
import type { ScreenRoute } from '../types'
import { useScan } from '../store'
import { haptic } from '../voice'

export interface ScanHeaderNativeProps {
  back?: ScreenRoute
  step?: string
  title: string
  onBack?: () => void
  navigate?: (route: ScreenRoute) => void
}

export function ScanHeaderNative({
  back,
  step,
  title,
  onBack,
  navigate: navigateProp,
}: ScanHeaderNativeProps) {
  const scan = useScan() as ReturnType<typeof useScan> & {
    navigate?: (route: ScreenRoute) => void
  }
  const { draft } = scan
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  const seconds = draft.startedAt ? Math.max(0, Math.round((now - draft.startedAt) / 1000)) : 0
  const late = seconds > 180
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  const clock = `${mm}:${ss}`

  const handleBack = () => {
    haptic('tap')
    onBack?.()
    if (back) {
      ;(navigateProp ?? scan.navigate)?.(back)
    }
  }

  const cleanPlate = draft.plate.trim().toUpperCase()

  return (
    <SafeAreaView edges={['top']} style={styles.safeWrap}>
      <View style={styles.header}>
        <Pressable
          onPress={handleBack}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          hitSlop={8}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
        >
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
        </Pressable>

        <View style={styles.centerWrap}>
          {step || cleanPlate ? (
            <Text style={styles.stepText} numberOfLines={1}>
              {step ?? ''}
              {step && cleanPlate ? ' · ' : ''}
              {cleanPlate ? <Text style={styles.plateBold}>{cleanPlate}</Text> : null}
            </Text>
          ) : null}
          <Text style={styles.titleText} numberOfLines={1}>
            {title}
          </Text>
        </View>

        <View
          accessibilityLabel={`Tiempo ${clock}`}
          style={[styles.timerPill, late ? styles.timerPillLate : styles.timerPillNormal]}
        >
          <Ionicons
            name="timer-outline"
            size={15}
            color={late ? COLORS.dangerFg : COLORS.dark}
          />
          <Text style={[styles.timerText, late ? styles.timerTextLate : styles.timerTextNormal]}>
            {clock}
          </Text>
        </View>
      </View>
    </SafeAreaView>
  )
}

export default ScanHeaderNative

const styles = StyleSheet.create({
  safeWrap: {
    backgroundColor: COLORS.dark,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.dark,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 11,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  centerWrap: {
    flex: 1,
    minWidth: 0,
  },
  stepText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '600',
  },
  plateBold: {
    color: '#FFFFFF',
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  titleText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 17,
  },
  timerPillNormal: {
    backgroundColor: COLORS.yellow,
  },
  timerPillLate: {
    backgroundColor: COLORS.dangerBg,
  },
  timerText: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  timerTextNormal: {
    color: COLORS.dark,
  },
  timerTextLate: {
    color: COLORS.dangerFg,
  },
})
