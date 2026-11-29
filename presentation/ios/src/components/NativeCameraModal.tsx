import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  GestureResponderEvent,
  Modal,
  Pressable,
  StyleSheet,
  Text,
   useWindowDimensions,
  View,
} from 'react-native'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as ImagePicker from 'expo-image-picker'
import { StatusBar } from 'expo-status-bar'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Defs, Mask, Path, Rect } from 'react-native-svg'
import { Ionicons } from '@expo/vector-icons'
import { COLORS } from '../theme'
import type { CameraMode, CameraStep, StepState } from '../types'
import { haptic, say, stopVoice } from '../voice'

export interface NativeCameraModalProps {
  visible: boolean
  mode: CameraMode
  title: string
  subtitle?: string
  steps?: CameraStep[]
  stepStatus?: Record<string, StepState | undefined>
  stepNote?: Record<string, string | undefined>
  onCapture?: (uri: string) => void
  onStepCapture?: (uri: string, step: CameraStep, index: number) => void
  onClose: () => void
  onManual?: () => void
}

const ZOOM_PRESETS = [1, 2, 3, 4] as const
const MIN_ZOOM = 1.0
const MAX_ZOOM = 5.0

const HINTS: Record<CameraMode, string> = {
  plate: 'Encuadra la matrícula dentro del recuadro',
  tire: 'Mete la rueda entera dentro del círculo',
  tread: 'Coloca la moneda de 1 € de pie en el surco',
}

/**
 * Maps user-facing zoom multiplier z (1.0 .. 5.0) onto expo-camera normalized zoom (0 .. 1).
 * On iOS AVCaptureDevice: 0.0 -> 1x, ~0.125 -> 2x, 0.25 -> 3x, ~0.375 -> 4x, 0.5 -> 5x.
 */
function toExpoZoom(multiplier: number): number {
  return Math.min(1, Math.max(0, (multiplier - 1) / 8))
}

function clampZoom(z: number): number {
  return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) * 10) / 10
}

export function NativeCameraModal({
  visible,
  mode,
  title,
  subtitle,
  steps,
  stepStatus,
  stepNote,
  onCapture,
  onStepCapture,
  onClose,
  onManual,
}: NativeCameraModalProps) {
  const insets = useSafeAreaInsets()
  const { width: vw, height: vh } = useWindowDimensions()
  const [permission, requestPermission] = useCameraPermissions()

  const cameraRef = useRef<CameraView>(null)
  const capturingRef = useRef(false)
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const zoomRef = useRef<number>(1)
  const pinchRef = useRef<{ startDist: number; startZoom: number } | null>(null)

  const [idx, setIdx] = useState(0)
  const [torchOn, setTorchOn] = useState(false)
  const [zoomMultiplier, setZoomMultiplier] = useState<number>(1)
  const [flash, setFlash] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [cameraReady, setCameraReady] = useState(false)
  const [mountError, setMountError] = useState<string | null>(null)

  const hasSteps = Boolean(steps && steps.length > 0)
  const safeIdx = hasSteps && steps ? Math.min(idx, steps.length - 1) : 0
  const step = hasSteps && steps ? steps[safeIdx] : undefined
  const curMode: CameraMode = step?.mode ?? mode
  const curTitle = step?.title ?? title

  // Reset modal state on open/close
  useEffect(() => {
    if (visible) {
      setIdx(0)
      setTorchOn(false)
      zoomRef.current = 1
      setZoomMultiplier(1)
      pinchRef.current = null
      capturingRef.current = false
      setCapturing(false)
      setFlash(false)
      setMountError(null)
    } else {
      stopVoice()
      setTorchOn(false)
    }
  }, [visible])

  // Auto-request camera permission when modal opens
  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) {
      void requestPermission()
    }
  }, [visible, permission, requestPermission])

  // Speak step voice instruction when step changes while visible
  useEffect(() => {
    if (!visible) return
    if (step?.voice) {
      say(step.voice)
    }
  }, [visible, step?.id, step?.voice])

  // Cleanup timers and voice on unmount
  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
      stopVoice()
    }
  }, [])

  const applyZoom = useCallback((nextRaw: number, withHaptic = false) => {
    const next = clampZoom(nextRaw)
    if (next === zoomRef.current) return
    zoomRef.current = next
    setZoomMultiplier(next)
    if (withHaptic) haptic('tap')
  }, [])

  const handleClose = useCallback(() => {
    stopVoice()
    setTorchOn(false)
    onClose()
  }, [onClose])

  const handleManual = useCallback(() => {
    stopVoice()
    setTorchOn(false)
    if (onManual) onManual()
    else onClose()
  }, [onManual, onClose])

  const deliver = useCallback(
    (uri: string) => {
      if (hasSteps && steps && step) {
        onStepCapture?.(uri, step, safeIdx)
        if (safeIdx < steps.length - 1) {
          setIdx((prev) => prev + 1)
        } else {
          stopVoice()
          setTorchOn(false)
          onClose()
        }
      } else {
        onCapture?.(uri)
        stopVoice()
        setTorchOn(false)
        onClose()
      }
    },
    [hasSteps, steps, step, safeIdx, onStepCapture, onCapture, onClose],
  )

  const handleShutter = useCallback(async () => {
    if (capturingRef.current || !cameraRef.current || !cameraReady) return
    capturingRef.current = true
    setCapturing(true)
    haptic('tap')

    setFlash(true)
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    flashTimerRef.current = setTimeout(() => setFlash(false), 110)

    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.88,
        skipProcessing: false,
      })
      capturingRef.current = false
      setCapturing(false)
      if (photo?.uri) {
        deliver(photo.uri)
      }
    } catch {
      capturingRef.current = false
      setCapturing(false)
      haptic('error')
    }
  }, [cameraReady, deliver])

  const handlePickGallery = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      })
      if (!result.canceled && result.assets?.[0]?.uri) {
        haptic('tap')
        deliver(result.assets[0].uri)
      }
    } catch {
      haptic('error')
    }
  }, [deliver])

  const handleSkipStep = useCallback(() => {
    haptic('tap')
    if (hasSteps && steps && safeIdx < steps.length - 1) {
      setIdx((prev) => prev + 1)
    } else {
      handleClose()
    }
  }, [hasSteps, steps, safeIdx, handleClose])

  const toggleTorch = useCallback(() => {
    haptic('tap')
    setTorchOn((prev) => !prev)
  }, [])

  // Two-finger pinch-to-zoom handlers
  const getTouchDistance = (e: GestureResponderEvent): number | null => {
    const touches = e.nativeEvent.touches
    if (!touches || touches.length < 2) return null
    const dx = touches[0].pageX - touches[1].pageX
    const dy = touches[0].pageY - touches[1].pageY
    return Math.hypot(dx, dy)
  }

  const handleTouchStart = (e: GestureResponderEvent) => {
    const dist = getTouchDistance(e)
    if (dist !== null && dist > 8) {
      pinchRef.current = { startDist: dist, startZoom: zoomRef.current }
    }
  }

  const handleTouchMove = (e: GestureResponderEvent) => {
    const dist = getTouchDistance(e)
    if (dist === null) {
      pinchRef.current = null
      return
    }
    if (!pinchRef.current) {
      pinchRef.current = { startDist: Math.max(10, dist), startZoom: zoomRef.current }
      return
    }
    const ratio = dist / pinchRef.current.startDist
    applyZoom(pinchRef.current.startZoom * ratio, false)
  }

  const handleTouchEnd = (e: GestureResponderEvent) => {
    if (!e.nativeEvent.touches || e.nativeEvent.touches.length < 2) {
      pinchRef.current = null
    }
  }

  const zoomNormalized = toExpoZoom(zoomMultiplier)
  const isPresetZoom = ZOOM_PRESETS.some((p) => Math.abs(zoomMultiplier - p) < 0.05)
  const canUseCamera = Boolean(permission?.granted && !mountError)

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <View style={styles.root}>
        <StatusBar style="light" />

        {/* Live Camera Surface with Pinch-to-Zoom */}
        <View
          style={StyleSheet.absoluteFill}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          {permission?.granted && !mountError ? (
            <CameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              facing="back"
              mode="picture"
              active={visible}
              enableTorch={torchOn}
              zoom={zoomNormalized}
              animateShutter={false}
              onCameraReady={() => setCameraReady(true)}
              onMountError={(err) => setMountError(err.message || 'No se pudo iniciar la cámara')}
            />
          ) : null}
        </View>

        {/* Native Guide Overlay */}
        {canUseCamera && <GuideOverlay mode={curMode} vw={vw} vh={vh} />}

        {/* Top Header */}
        <View style={[styles.header, { paddingTop: Math.max(insets.top + 6, 16) }]}>
          <Pressable
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Cerrar cámara"
            hitSlop={10}
            style={({ pressed }) => [styles.iconCircleBtn, pressed && styles.pressed]}
          >
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </Pressable>

          <View style={styles.headerTextWrap}>
            {subtitle ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
            <Text style={styles.headerTitle} numberOfLines={1}>
              {curTitle}
            </Text>
          </View>

          {hasSteps ? (
            <Pressable
              onPress={handleSkipStep}
              accessibilityRole="button"
              style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
            >
              <Text style={styles.skipBtnText}>Saltar</Text>
            </Pressable>
          ) : onManual ? (
            <Pressable
              onPress={handleManual}
              accessibilityRole="button"
              style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
            >
              <Text style={styles.skipBtnText}>Manual</Text>
            </Pressable>
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>

        {/* Step Status Pills (Sequential Multi-Step Mode) */}
        {hasSteps && steps ? (
          <View style={[styles.stepsRow, { top: Math.max(insets.top + 6, 16) + 56 }]}>
            {steps.map((st, i) => {
              const state = stepStatus?.[st.id]
              const isCurrent = i === safeIdx
              const bg =
                state === 'ok'
                  ? COLORS.okSolid
                  : state === 'warn'
                    ? COLORS.warnSolid
                    : state === 'error'
                      ? COLORS.dangerSolid
                      : isCurrent
                        ? COLORS.yellow
                        : 'rgba(0,0,0,0.65)'
              const fg = isCurrent && !state ? COLORS.dark : '#FFFFFF'
              return (
                <View key={st.id} style={[styles.stepPill, { backgroundColor: bg }]}>
                  {state === 'busy' ? (
                    <ActivityIndicator size="small" color={fg} style={{ transform: [{ scale: 0.75 }] }} />
                  ) : state === 'ok' ? (
                    <Text style={[styles.stepPillText, { color: fg }]}>✓</Text>
                  ) : state === 'warn' ? (
                    <Text style={[styles.stepPillText, { color: fg }]}>!</Text>
                  ) : state === 'error' ? (
                    <Text style={[styles.stepPillText, { color: fg }]}>✕</Text>
                  ) : null}
                  <Text style={[styles.stepPillText, { color: fg }]} numberOfLines={1}>
                    {st.title}
                  </Text>
                  {stepNote?.[st.id] ? (
                    <Text style={[styles.stepPillNote, { color: fg }]}>{stepNote[st.id]}</Text>
                  ) : null}
                </View>
              )
            })}
          </View>
        ) : null}

        {/* Hint Pill */}
        {canUseCamera ? (
          <View
            pointerEvents="none"
            style={[
              styles.hintWrap,
              {
                top: Math.max(insets.top + 6, 16) + (hasSteps ? 98 : 60),
              },
            ]}
          >
            <View style={styles.hintPill}>
              <Text style={styles.hintText}>
                {hasSteps && steps ? `Foto ${safeIdx + 1} de ${steps.length} · ` : ''}
                {HINTS[curMode]}
              </Text>
            </View>
          </View>
        ) : null}

        {/* Permission or Simulator Fallback Card */}
        {!canUseCamera ? (
          <View style={styles.fallbackCardWrap}>
            <View style={styles.fallbackCard}>
              <Ionicons name="camera-outline" size={40} color={COLORS.yellow} />
              <Text style={styles.fallbackTitle}>
                {mountError
                  ? 'Cámara no disponible'
                  : 'Permiso de cámara necesario'}
              </Text>
              <Text style={styles.fallbackBody}>
                {mountError
                  ? 'Este dispositivo o simulador no tiene cámara activa. Puedes elegir una foto directamente de Fotos / Galería.'
                  : 'Activa el acceso a la cámara para escanear matrículas, flancos y dibujo en vivo, o elige una foto de tu galería.'}
              </Text>
              {!permission?.granted && permission?.canAskAgain !== false ? (
                <Pressable
                  onPress={() => void requestPermission()}
                  style={({ pressed }) => [styles.primaryYellowBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.primaryYellowBtnText}>Permitir cámara</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => void handlePickGallery()}
                style={({ pressed }) => [
                  permission?.granted || permission?.canAskAgain === false
                    ? styles.primaryYellowBtn
                    : styles.secondaryDarkBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons
                  name="images-outline"
                  size={20}
                  color={
                    permission?.granted || permission?.canAskAgain === false
                      ? COLORS.dark
                      : '#FFFFFF'
                  }
                />
                <Text
                  style={
                    permission?.granted || permission?.canAskAgain === false
                      ? styles.primaryYellowBtnText
                      : styles.secondaryDarkBtnText
                  }
                >
                  Elegir de Fotos / Galería
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Bottom Controls: One-Handed Zoom Bar + Shutter Row */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom + 14, 24) }]}>
          {canUseCamera ? (
            <View style={styles.zoomBar}>
              <Pressable
                onPress={() => applyZoom(zoomRef.current - 0.5, true)}
                disabled={zoomMultiplier <= MIN_ZOOM}
                accessibilityRole="button"
                accessibilityLabel="Alejar zoom"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.zoomStepBtn,
                  zoomMultiplier <= MIN_ZOOM && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.zoomStepBtnText}>−</Text>
              </Pressable>

              <View style={styles.zoomPresetsWrap}>
                {ZOOM_PRESETS.map((preset) => {
                  const active = Math.abs(zoomMultiplier - preset) < 0.05
                  return (
                    <Pressable
                      key={preset}
                      onPress={() => applyZoom(preset, true)}
                      accessibilityRole="button"
                      accessibilityLabel={`Zoom ${preset}x`}
                      style={[styles.zoomPresetPill, active && styles.zoomPresetPillActive]}
                    >
                      <Text style={[styles.zoomPresetText, active && styles.zoomPresetTextActive]}>
                        {preset}×
                      </Text>
                    </Pressable>
                  )
                })}

                {!isPresetZoom ? (
                  <Pressable
                    onPress={() => applyZoom(1, true)}
                    accessibilityRole="button"
                    accessibilityLabel={`Zoom ${zoomMultiplier.toFixed(1)}x, tocar para 1x`}
                    style={[styles.zoomPresetPill, styles.zoomPresetPillActive]}
                  >
                    <Text style={[styles.zoomPresetText, styles.zoomPresetTextActive]}>
                      {zoomMultiplier.toFixed(1)}×
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <Pressable
                onPress={() => applyZoom(zoomRef.current + 0.5, true)}
                disabled={zoomMultiplier >= MAX_ZOOM}
                accessibilityRole="button"
                accessibilityLabel="Acercar zoom"
                hitSlop={8}
                style={({ pressed }) => [
                  styles.zoomStepBtn,
                  zoomMultiplier >= MAX_ZOOM && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.zoomStepBtnText}>+</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.shutterRow}>
            {/* Bottom-Left: Native Gallery Picker */}
            <Pressable
              onPress={() => void handlePickGallery()}
              accessibilityRole="button"
              accessibilityLabel="Elegir foto de la galería"
              style={({ pressed }) => [styles.sideActionBtn, pressed && styles.pressed]}
            >
              <Ionicons name="images-outline" size={24} color="#FFFFFF" />
            </Pressable>

            {/* Center: Instant Single-Click Shutter */}
            <Pressable
              onPress={() => void handleShutter()}
              disabled={!canUseCamera || !cameraReady || capturing}
              accessibilityRole="button"
              accessibilityLabel="Hacer foto"
              style={({ pressed }) => [
                styles.shutterOuter,
                (!canUseCamera || !cameraReady || capturing) && styles.disabledShutter,
                pressed && { transform: [{ scale: 0.94 }] },
              ]}
            >
              <View style={styles.shutterInner} />
            </Pressable>

            {/* Bottom-Right: Torch Toggle */}
            <Pressable
              onPress={toggleTorch}
              disabled={!canUseCamera}
              accessibilityRole="button"
              accessibilityLabel={torchOn ? 'Apagar linterna' : 'Encender linterna'}
              style={({ pressed }) => [
                styles.sideActionBtn,
                torchOn && styles.sideActionBtnActive,
                !canUseCamera && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name={torchOn ? 'flashlight' : 'flashlight-outline'}
                size={24}
                color={torchOn ? COLORS.dark : '#FFFFFF'}
              />
            </Pressable>
          </View>
        </View>

        {/* Brief White Shutter Flash (110ms) */}
        {flash ? <View pointerEvents="none" style={styles.flashOverlay} /> : null}
      </View>
    </Modal>
  )
}

function GuideOverlay({ mode, vw, vh }: { mode: CameraMode; vw: number; vh: number }) {
  const cx = vw / 2
  const cy = vh / 2

  if (mode === 'plate') {
    const rectW = Math.round(vw * 0.78)
    const rectH = 92
    const rx = (vw - rectW) / 2
    const ry = (vh - rectH) / 2

    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={vw} height={vh} style={StyleSheet.absoluteFill}>
          <Defs>
            <Mask id="plateMask">
              <Rect x={0} y={0} width={vw} height={vh} fill="white" />
              <Rect x={rx} y={ry} width={rectW} height={rectH} rx={14} ry={14} fill="black" />
            </Mask>
          </Defs>
          <Rect x={0} y={0} width={vw} height={vh} fill="rgba(0,0,0,0.52)" mask="url(#plateMask)" />
        </Svg>
        <View
          style={[
            styles.plateFrame,
            {
              width: rectW,
              height: rectH,
              left: rx,
              top: ry,
            },
          ]}
        >
          <View style={styles.plateEuBand}>
            <Text style={styles.plateEuText}>E</Text>
          </View>
        </View>
      </View>
    )
  }

  if (mode === 'tire') {
    const size = Math.min(Math.round(vw * 0.82), 320)
    const r = size / 2
    // Top arc (-52 deg to +52 deg from top center)
    const angleRad = (52 * Math.PI) / 180
    const arcR = r + 3
    const x1 = cx - arcR * Math.sin(angleRad)
    const y1 = cy - arcR * Math.cos(angleRad)
    const x2 = cx + arcR * Math.sin(angleRad)
    const y2 = cy - arcR * Math.cos(angleRad)
    const arcPath = `M ${x1} ${y1} A ${arcR} ${arcR} 0 0 1 ${x2} ${y2}`

    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={vw} height={vh} style={StyleSheet.absoluteFill}>
          <Defs>
            <Mask id="tireMask">
              <Rect x={0} y={0} width={vw} height={vh} fill="white" />
              <Circle cx={cx} cy={cy} r={r} fill="black" />
            </Mask>
          </Defs>
          <Rect x={0} y={0} width={vw} height={vh} fill="rgba(0,0,0,0.52)" mask="url(#tireMask)" />
          <Circle cx={cx} cy={cy} r={r} stroke={COLORS.yellow} strokeWidth={3} fill="none" />
          <Path d={arcPath} stroke={COLORS.yellow} strokeWidth={9} strokeLinecap="round" fill="none" />
        </Svg>

        <View style={[styles.guideBadgeWrap, { top: cy - r - 40 }]}>
          <View style={styles.guideBadge}>
            <Text style={styles.guideBadgeText}>TEXTO DEL LATERAL AQUÍ</Text>
          </View>
        </View>
      </View>
    )
  }

  // mode === 'tread'
  const size = Math.min(Math.round(vw * 0.56), 230)
  const r = size / 2
  const innerR = (size * 0.7125) / 2
  const lineY = cy - r + size * 0.78
  const lineHalfW = (size * 1.36) / 2

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={vw} height={vh} style={StyleSheet.absoluteFill}>
        <Defs>
          <Mask id="treadMask">
            <Rect x={0} y={0} width={vw} height={vh} fill="white" />
            <Circle cx={cx} cy={cy} r={r} fill="black" />
          </Mask>
        </Defs>
        <Rect x={0} y={0} width={vw} height={vh} fill="rgba(0,0,0,0.52)" mask="url(#treadMask)" />
        {/* Outer 1 EUR coin circle */}
        <Circle cx={cx} cy={cy} r={r} stroke={COLORS.yellow} strokeWidth={3} fill="none" />
        {/* Inner 71.25% bimetallic dashed circle */}
        <Circle
          cx={cx}
          cy={cy}
          r={innerR}
          stroke="rgba(255,255,255,0.82)"
          strokeWidth={1.8}
          strokeDasharray="6 5"
          fill="none"
        />
        {/* Horizontal green tread surface line at 78% height */}
        <Path
          d={`M ${cx - lineHalfW} ${lineY} L ${cx + lineHalfW} ${lineY}`}
          stroke="#34D399"
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </Svg>

      <View style={[styles.guideBadgeWrap, { top: cy - r - 38 }]}>
        <View style={styles.guideBadge}>
          <Text style={styles.guideBadgeText}>MONEDA 1 € RECTA</Text>
        </View>
      </View>
    </View>
  )
}

export default NativeCameraModal

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 12,
    zIndex: 10,
  },
  iconCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
  },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 13,
    fontWeight: '600',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  skipBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.58)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  stepsRow: {
    position: 'absolute',
    left: 12,
    right: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    zIndex: 10,
  },
  stepPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  stepPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stepPillNote: {
    fontSize: 12,
    fontWeight: '800',
  },
  hintWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 10,
  },
  hintPill: {
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
  },
  hintText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  plateFrame: {
    position: 'absolute',
    borderRadius: 14,
    borderWidth: 3,
    borderColor: COLORS.yellow,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  plateEuBand: {
    width: 24,
    height: '100%',
    backgroundColor: 'rgba(0, 51, 153, 0.55)',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 10,
  },
  plateEuText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  guideBadgeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  guideBadge: {
    backgroundColor: COLORS.yellow,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
  },
  guideBadgeText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  fallbackCardWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  fallbackCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.dark,
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  fallbackTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  fallbackBody: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 4,
  },
  primaryYellowBtn: {
    width: '100%',
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.yellow,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryYellowBtnText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  secondaryDarkBtn: {
    width: '100%',
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.14)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryDarkBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 20,
    gap: 16,
    zIndex: 10,
  },
  zoomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 6,
  },
  zoomStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomStepBtnText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 22,
  },
  zoomPresetsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  zoomPresetPill: {
    minWidth: 42,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomPresetPillActive: {
    backgroundColor: COLORS.yellow,
  },
  zoomPresetText: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  zoomPresetTextActive: {
    color: COLORS.dark,
    fontWeight: '800',
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 36,
  },
  sideActionBtn: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideActionBtnActive: {
    backgroundColor: COLORS.yellow,
  },
  shutterOuter: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  shutterInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.yellow,
  },
  disabledShutter: {
    opacity: 0.5,
  },
  disabledBtn: {
    opacity: 0.35,
  },
  pressed: {
    opacity: 0.75,
  },
  flashOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255,255,255,0.78)',
    zIndex: 30,
  },
})
