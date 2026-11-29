import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { api, mediaUrl } from '../api'
import DepthBarsNative from '../components/DepthBarsNative'
import NativeCameraModal from '../components/NativeCameraModal'
import ScanHeaderNative from '../components/ScanHeaderNative'
import SidewallBoxesNative from '../components/SidewallBoxesNative'
import { POSITIONS, tireDepths, tireDone, useScan, ZONES } from '../store'
import { COLORS, depthStatus, formatMm } from '../theme'
import type { CameraStep, ScreenRoute, StepState, TirePosition, Zone } from '../types'
import { haptic, say, sayDepth } from '../voice'

export interface TireScanScreenProps {
  position?: TirePosition
  navigate?: (route: ScreenRoute) => void
}

type StepId = 'sidewall' | Zone

const WHEEL_NAMES: Record<TirePosition, string> = {
  FL: 'Delantera izquierda',
  FR: 'Delantera derecha',
  RL: 'Trasera izquierda',
  RR: 'Trasera derecha',
}

const WHEEL_SHORT: Record<TirePosition, string> = {
  FL: 'Del. izq.',
  FR: 'Del. dcha.',
  RL: 'Tras. izq.',
  RR: 'Tras. dcha.',
}

const ZONE_LABELS: Record<Zone, string> = {
  inner: 'Interior',
  center: 'Centro',
  outer: 'Exterior',
}

const METHOD_LABELS: Record<string, string> = {
  cv: 'Medido con moneda de 1 €',
  vlm: 'Estimado por IA sin moneda: compruébalo',
  manual: 'Introducido manualmente',
  mixed: 'Moneda + IA',
  none: 'Sin medida',
}

interface NoticeBanner {
  type: 'ok' | 'warn' | 'error'
  text: string
}

function getAlignmentWearWarning(
  inner: number | null,
  center: number | null,
  outer: number | null,
): string | null {
  if (inner !== null && outer !== null) {
    const diff = Math.abs(inner - outer)
    if (diff > 0.8) {
      const side = inner < outer ? 'interior' : 'exterior'
      return `Desgaste irregular ${side} (Δ ${formatMm(diff)} mm): revisar alineación / paralelo.`
    }
  }
  if (inner !== null && center !== null && outer !== null) {
    if (center < Math.min(inner, outer) - 0.8) {
      return 'Desgaste acusado en el centro: revisar presión excesiva.'
    }
    if (center > Math.max(inner, outer) + 0.8) {
      return 'Desgaste en ambos hombros: revisar baja presión.'
    }
  }
  return null
}

export function TireScanScreen({ position: posProp, navigate: navProp }: TireScanScreenProps) {
  const scan = useScan() as ReturnType<typeof useScan> & {
    route?: ScreenRoute
    navigate?: (route: ScreenRoute) => void
  }
  const { draft, updateTire, setGroove, startClock } = scan

  const navigate = useCallback(
    (route: ScreenRoute) => {
      ;(navProp ?? scan.navigate)?.(route)
    },
    [navProp, scan.navigate],
  )

  const rawPos =
    posProp ?? (scan.route?.name === 'tireScan' ? scan.route.position : 'FL')
  const pos: TirePosition = POSITIONS.includes(rawPos) ? rawPos : 'FL'

  const tire = draft.tires[pos]
  const depth = tireDepths(tire)
  const idx = POSITIONS.indexOf(pos)
  const nextPos = POSITIONS.slice(idx + 1)
    .concat(POSITIONS.slice(0, idx))
    .find((p) => !tireDone(draft.tires[p]))

  const [burstSteps, setBurstSteps] = useState<CameraStep[] | null>(null)
  const [status, setStatus] = useState<Record<string, StepState | undefined>>({})
  const [note, setNote] = useState<Record<string, string | undefined>>({})
  const [notice, setNotice] = useState<NoticeBanner | null>(null)
  const [zoomUri, setZoomUri] = useState<string | null>(null)
  const [manualInputs, setManualInputs] = useState<Partial<Record<Zone, string>>>({})

  const autoOpenedRef = useRef<string | null>(null)
  const nowDone = tireDone(tire)
  const wasDoneRef = useRef<boolean>(nowDone)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const stepFor = useCallback((id: StepId): CameraStep => {
    if (id === 'sidewall') {
      return { id: 'sidewall', mode: 'tire', title: 'Flanco', voice: 'step_sidewall' }
    }
    return {
      id,
      mode: 'tread',
      title: `Ranura ${ZONE_LABELS[id]}`,
      voice: `step_${id}`,
    }
  }, [])

  const openBurst = useCallback((steps: CameraStep[]) => {
    if (!steps.length) return
    setStatus((prev) => {
      const next = { ...prev }
      for (const st of steps) next[st.id] = undefined
      return next
    })
    setBurstSteps(steps)
  }, [])

  // Sync manual mm inputs when wheel position or groove readings update externally
  useEffect(() => {
    const nextManual: Partial<Record<Zone, string>> = {}
    for (const z of ZONES) {
      const mm = tire.grooves[z]?.depth_mm
      nextManual[z] = typeof mm === 'number' && !Number.isNaN(mm) ? formatMm(mm) : ''
    }
    setManualInputs(nextManual)
  }, [
    pos,
    tire.grooves.inner?.depth_mm,
    tire.grooves.center?.depth_mm,
    tire.grooves.outer?.depth_mm,
  ])

  // Auto-open camera ONLY for sidewall Quick Scan on untouched wheel (coin is NEVER forced!)
  useEffect(() => {
    setNotice(null)
    if (autoOpenedRef.current === pos) return
    autoOpenedRef.current = pos
    const t0 = draft.tires[pos]
    const untouched =
      t0 &&
      !t0.sidewall &&
      !t0.code.trim() &&
      Object.keys(t0.grooves).length === 0
    if (untouched) {
      openBurst([stepFor('sidewall')])
    }
  }, [pos, draft.tires, openBurst, stepFor])

  // Speak completion when wheel transitions from incomplete to done
  useEffect(() => {
    if (!wasDoneRef.current && nowDone) {
      say('tire_done')
    }
    wasDoneRef.current = nowDone
  }, [nowDone, pos])

  const handleStepCapture = async (uri: string, step: CameraStep) => {
    startClock()
    const id = step.id as StepId
    if (mountedRef.current) {
      setStatus((prev) => ({ ...prev, [id]: 'busy' }))
      setNote((prev) => ({ ...prev, [id]: undefined }))
    }

    if (id === 'sidewall') {
      try {
        const spec = await api.analyzeSidewall(uri)
        updateTire(pos, { sidewall: spec, code: spec.raw_text ?? '' })
        if (!mountedRef.current) return

        const ok = Boolean(
          spec.width_mm || spec.rim_inches || spec.dot || spec.brand,
        )
        setStatus((prev) => ({ ...prev, sidewall: ok ? 'ok' : 'warn' }))
        const sizeStr = spec.width_mm
          ? `${spec.width_mm}/${spec.aspect_ratio ?? '?'} R${spec.rim_inches ?? '?'}`
          : spec.brand ?? ''
        setNote((prev) => ({ ...prev, sidewall: ok ? sizeStr || undefined : undefined }))
        haptic(ok ? 'success' : 'warning')
        say(ok ? 'sidewall_ok' : 'sidewall_bad')

        if (!ok) {
          const reason = spec.notes?.find((n) => n && n !== 'texto vacío')
          setNotice({
            type: 'warn',
            text: reason
              ? `No se pudo leer el flanco: ${reason}`
              : 'No se ha leído bien el flanco: repite la foto con el texto en el arco o edítalo abajo.',
          })
        } else {
          setNotice(null)
        }
      } catch (e) {
        if (!mountedRef.current) return
        setStatus((prev) => ({ ...prev, sidewall: 'error' }))
        haptic('error')
        say('sidewall_bad')
        setNotice({
          type: 'error',
          text: `No se pudo leer el flanco: ${(e as Error).message}`,
        })
      }
      return
    }

    // Groove depth measurement (inner / outer)
    try {
      const g = await api.analyzeGroove(id, uri)
      setGroove(pos, g)
      if (!mountedRef.current) return

      const state: StepState =
        g.depth_mm === null
          ? 'error'
          : g.quality_warnings.length || g.method === 'vlm'
            ? 'warn'
            : 'ok'
      setStatus((prev) => ({ ...prev, [id]: state }))
      setNote((prev) => ({
        ...prev,
        [id]: g.depth_mm === null ? undefined : `${formatMm(g.depth_mm)} mm`,
      }))
      haptic(state === 'ok' ? 'success' : state === 'warn' ? 'warning' : 'error')

      if (g.depth_mm === null) {
        const wrongAngle = g.quality_warnings.some((w) =>
          w.toLowerCase().includes('moneda entera'),
        )
        say(wrongAngle ? 'coin_retake' : 'coin_missing')
        setNotice({
          type: 'error',
          text: `${ZONE_LABELS[id]}: no se detectó la moneda en el surco. Colócala de pie tocando el fondo o introduce los mm manualmente.`,
        })
      } else {
        sayDepth(g.depth_mm)
      }
    } catch (e) {
      if (!mountedRef.current) return
      setStatus((prev) => ({ ...prev, [id]: 'error' }))
      haptic('error')
      say('error')
      setNotice({
        type: 'error',
        text: `No se pudo medir ${ZONE_LABELS[id].toLowerCase()}: ${(e as Error).message}`,
      })
    }
  }

  const commitManualDepth = (zone: Zone, rawText: string) => {
    const trimmed = rawText.trim()
    const parsed = trimmed === '' ? null : Number(trimmed.replace(',', '.'))
    const prev = tire.grooves[zone]
    const cleanVal =
      parsed === null || Number.isNaN(parsed)
        ? null
        : Math.round(Math.min(12, Math.max(0, parsed)) * 10) / 10

    setManualInputs((m) => ({
      ...m,
      [zone]: cleanVal === null ? '' : formatMm(cleanVal),
    }))

    if (cleanVal === (prev?.depth_mm ?? null)) return
    startClock()
    setGroove(pos, {
      zone,
      depth_mm: cleanVal,
      method: 'manual',
      image: prev?.image ?? null,
      debug_image: prev?.debug_image ?? null,
      quality_warnings: [],
    })
  }

  const s = tire.sidewall
  const vlmNotes = s?.notes?.filter((n) => n && n !== 'texto vacío') ?? []
  const isBusy = (id: StepId) => status[id] === 'busy'
  const anyBusy = Object.values(status).some((v) => v === 'busy')
  const activeZones: Zone[] = ZONES.length ? ZONES : ['inner', 'outer']
  const missingGrooves = activeZones.filter(
    (z) => typeof tire.grooves[z]?.depth_mm !== 'number',
  )
  const alignmentWarning = getAlignmentWearWarning(
    depth.inner,
    depth.center,
    depth.outer,
  )

  return (
    <View style={styles.screen}>
      <ScanHeaderNative
        back={{ name: 'tires' }}
        step={`Rueda ${idx + 1} de 4`}
        title={WHEEL_NAMES[pos]}
        navigate={navigate}
      />

      {/* Quick 4-Wheel Switcher Strip */}
      <View style={styles.wheelTabs}>
        {POSITIONS.map((p) => {
          const active = p === pos
          const done = tireDone(draft.tires[p])
          return (
            <Pressable
              key={p}
              onPress={() => {
                if (p !== pos) {
                  haptic('tap')
                  navigate({ name: 'tireScan', position: p })
                }
              }}
              style={[styles.wheelTab, active && styles.wheelTabActive]}
            >
              <Text style={[styles.wheelTabText, active && styles.wheelTabTextActive]}>
                {WHEEL_SHORT[p]}
              </Text>
              {done ? (
                <Ionicons
                  name="checkmark-circle"
                  size={14}
                  color={active ? COLORS.yellow : COLORS.okFg}
                />
              ) : null}
            </Pressable>
          )
        })}
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Alert / Notice Banner */}
          {notice ? (
            <View
              style={[
                styles.noticeBanner,
                notice.type === 'ok'
                  ? styles.noticeOk
                  : notice.type === 'warn'
                    ? styles.noticeWarn
                    : styles.noticeErr,
              ]}
            >
              <Ionicons
                name={notice.type === 'ok' ? 'checkmark-circle' : 'warning'}
                size={20}
                color={
                  notice.type === 'ok'
                    ? COLORS.okFg
                    : notice.type === 'warn'
                      ? COLORS.warnFg
                      : COLORS.dangerFg
                }
              />
              <Text
                style={[
                  styles.noticeText,
                  {
                    color:
                      notice.type === 'ok'
                        ? COLORS.okFg
                        : notice.type === 'warn'
                          ? COLORS.warnFg
                          : COLORS.dangerFg,
                  },
                ]}
              >
                {notice.text}
              </Text>
              <Pressable onPress={() => setNotice(null)} hitSlop={10}>
                <Ionicons name="close" size={18} color={COLORS.muted} />
              </Pressable>
            </View>
          ) : null}

          {anyBusy && !burstSteps ? (
            <View style={styles.busyBanner}>
              <ActivityIndicator size="small" color={COLORS.infoFg} />
              <Text style={styles.busyBannerText}>Analizando fotos en segundo plano…</Text>
            </View>
          ) : null}

          {/* ================= FLANCO CARD ================= */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>FLANCO</Text>
              {s?.confidence ? (
                <Text style={styles.confidenceText}>
                  Confianza {Math.round(s.confidence * 100)} %
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={() => {
                haptic('tap')
                openBurst([stepFor('sidewall')])
              }}
              disabled={isBusy('sidewall')}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.sidewallBtn,
                isBusy('sidewall') && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              {isBusy('sidewall') ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Ionicons name="camera" size={20} color="#FFFFFF" />
              )}
              <Text style={styles.sidewallBtnText}>
                {isBusy('sidewall')
                  ? 'Leyendo el flanco…'
                  : s
                    ? 'Repetir foto del flanco'
                    : 'Foto del flanco'}
              </Text>
            </Pressable>

            <SidewallBoxesNative
              spec={s}
              onChange={(spec) =>
                updateTire(pos, { sidewall: spec, code: spec.raw_text ?? '' })
              }
            />

            {/* DOT Age Warning Banner */}
            {s?.age_status && s.age_status !== 'ok' ? (
              <View
                style={[
                  styles.ageBanner,
                  s.age_status === 'sustituir' ? styles.ageBannerReplace : styles.ageBannerWarn,
                ]}
              >
                <Ionicons
                  name="warning"
                  size={18}
                  color={s.age_status === 'sustituir' ? COLORS.dangerFg : COLORS.warnFg}
                />
                <Text
                  style={[
                    styles.ageBannerText,
                    {
                      color:
                        s.age_status === 'sustituir' ? COLORS.dangerFg : COLORS.warnFg,
                    },
                  ]}
                >
                  {s.age_status === 'sustituir'
                    ? 'Neumático de 10 años o más: se recomienda sustituirlo.'
                    : 'Neumático de más de 6 años: revisar grietas y endurecimiento.'}
                </Text>
              </View>
            ) : null}

            {/* VLM Error / Quality Notes */}
            {vlmNotes.length > 0 ? (
              <View style={styles.vlmNotesBox}>
                {vlmNotes.map((n, i) => (
                  <View key={`${n}-${i}`} style={styles.vlmNoteRow}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.warnFg} />
                    <Text style={styles.vlmNoteText}>{n}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {/* ================= BANDA DE RODADURA (OPCIONAL) CARD ================= */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>BANDA DE RODADURA</Text>
              <View style={styles.optionalBadge}>
                <Text style={styles.optionalBadgeText}>Opcional</Text>
              </View>
            </View>

            <Text style={styles.protocolNote}>
              Coloca una moneda de 1 € de pie en el surco (Interior y Exterior) tocando el
              fondo, con el iPhone recto a ~20 cm.
            </Text>

            {/* Sequential 2-Photo Capture Button */}
            <Pressable
              onPress={() => {
                haptic('tap')
                const targets = missingGrooves.length === 1 ? missingGrooves : activeZones
                openBurst(targets.map(stepFor))
              }}
              disabled={activeZones.some((z) => isBusy(z))}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.bothGroovesBtn,
                activeZones.some((z) => isBusy(z)) && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons name="camera-outline" size={20} color={COLORS.dark} />
              <Text style={styles.bothGroovesBtnText}>
                {missingGrooves.length === 0
                  ? 'Repetir Interior + Exterior (2 fotos)'
                  : missingGrooves.length === 1
                    ? `Medir ${ZONE_LABELS[missingGrooves[0]]} pendiente (1 foto)`
                    : 'Medir Interior + Exterior (2 fotos)'}
              </Text>
            </Pressable>

            {/* Individual Groove Rows (Interior | Exterior) */}
            {activeZones.map((zone) => {
              const g = tire.grooves[zone]
              const debugFullUrl = mediaUrl(g?.debug_image)
              const rawImgUrl = mediaUrl(g?.image)
              const zoneSt = depthStatus(g?.depth_mm)

              return (
                <View key={zone} style={styles.grooveSection}>
                  <View style={styles.grooveControlsRow}>
                    <Text style={styles.zoneTitle}>{ZONE_LABELS[zone]}</Text>

                    <Pressable
                      onPress={() => {
                        haptic('tap')
                        openBurst([stepFor(zone)])
                      }}
                      disabled={isBusy(zone)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.zoneCameraBtn,
                        isBusy(zone) && styles.disabledBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      {isBusy(zone) ? (
                        <ActivityIndicator size="small" color={COLORS.dark} />
                      ) : (
                        <Ionicons name="scan" size={17} color={COLORS.dark} />
                      )}
                      <Text style={styles.zoneCameraBtnText}>
                        {isBusy(zone) ? 'Midiendo…' : g?.image ? 'Repetir' : 'Foto'}
                      </Text>
                    </Pressable>

                    <View style={styles.mmInputWrap}>
                      <TextInput
                        value={manualInputs[zone] ?? ''}
                        onChangeText={(txt) =>
                          setManualInputs((m) => ({ ...m, [zone]: txt }))
                        }
                        onEndEditing={(e) => commitManualDepth(zone, e.nativeEvent.text)}
                        placeholder="mm"
                        placeholderTextColor="#A5A6AA"
                        keyboardType="decimal-pad"
                        maxLength={4}
                        returnKeyType="done"
                        style={styles.mmInput}
                      />
                    </View>
                  </View>

                  {g ? (
                    <View style={styles.grooveResultWrap}>
                      {debugFullUrl ? (
                        <Pressable
                          onPress={() => {
                            haptic('tap')
                            setZoomUri(debugFullUrl)
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Ampliar prueba de detección"
                          style={styles.proofImageWrap}
                        >
                          <Image
                            source={{ uri: debugFullUrl }}
                            style={styles.proofImage}
                            resizeMode="contain"
                          />
                          <View style={styles.proofCaptionPill}>
                            <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                            <Text style={styles.proofCaptionText}>
                              Rojo: moneda · Azul/verde: banda · Toca para ampliar
                            </Text>
                          </View>
                        </Pressable>
                      ) : rawImgUrl ? (
                        <Pressable
                          onPress={() => setZoomUri(rawImgUrl)}
                          style={styles.proofImageWrap}
                        >
                          <Image
                            source={{ uri: rawImgUrl }}
                            style={[styles.proofImage, { opacity: 0.8 }]}
                            resizeMode="contain"
                          />
                          <View style={styles.noCoinBanner}>
                            <Text style={styles.noCoinBannerText}>
                              Sin moneda detectada: esta foto no sirve como prueba
                            </Text>
                          </View>
                        </Pressable>
                      ) : null}

                      <View style={styles.readingMetaRow}>
                        <Text style={styles.readingMmBold}>
                          {formatMm(g.depth_mm)} mm
                        </Text>
                        <View
                          style={[
                            styles.miniStatusChip,
                            {
                              backgroundColor:
                                zoneSt === 'illegal'
                                  ? COLORS.dangerBg
                                  : zoneSt === 'replace'
                                    ? COLORS.replaceBg
                                    : zoneSt === 'watch'
                                      ? COLORS.warnBg
                                      : zoneSt === 'ok'
                                        ? COLORS.okBg
                                        : '#EDEDEA',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.miniStatusChipText,
                              {
                                color:
                                  zoneSt === 'illegal'
                                    ? COLORS.dangerFg
                                    : zoneSt === 'replace'
                                      ? COLORS.replaceFg
                                      : zoneSt === 'watch'
                                        ? COLORS.warnFg
                                        : zoneSt === 'ok'
                                          ? COLORS.okFg
                                          : COLORS.muted,
                              },
                            ]}
                          >
                            {zoneSt === 'illegal'
                              ? 'Ilegal'
                              : zoneSt === 'replace'
                                ? 'Cambiar'
                                : zoneSt === 'watch'
                                  ? 'Vigilar'
                                  : zoneSt === 'ok'
                                    ? 'Correcto'
                                    : 'Sin medir'}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.methodText}>
                        {g.depth_mm === null
                          ? 'Moneda no encontrada: repite la foto o escribe los mm del profundímetro.'
                          : (METHOD_LABELS[g.method] ?? g.method)}
                      </Text>

                      {g.quality_warnings.map((w, idxW) => (
                        <Text key={`${w}-${idxW}`} style={styles.warningItemText}>
                          ⚠ {w}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              )
            })}
          </View>

          {/* Depth Bars Visualization */}
          <DepthBarsNative
            inner={depth.inner}
            center={depth.center}
            outer={depth.outer}
          />

          {/* Alignment Wear Warning (|inner - outer| > 0.8) */}
          {alignmentWarning ? (
            <View style={styles.alignmentBanner}>
              <Ionicons name="warning" size={20} color={COLORS.warnFg} />
              <Text style={styles.alignmentText}>{alignmentWarning}</Text>
            </View>
          ) : null}

          {/* Primary Navigation CTA */}
          <Pressable
            onPress={() => {
              haptic('tap')
              if (nextPos) {
                navigate({ name: 'tireScan', position: nextPos })
              } else {
                navigate({ name: 'summary' })
              }
            }}
            accessibilityRole="button"
            style={({ pressed }) => [
              nowDone ? styles.primaryCta : styles.outlineCta,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.primaryCtaText}>
              {!nowDone ? 'Saltar · ' : ''}
              {nextPos
                ? `Siguiente rueda: ${WHEEL_SHORT[nextPos]}`
                : 'Ir al resumen'}
            </Text>
            <Ionicons name="arrow-forward" size={20} color={COLORS.dark} />
          </Pressable>

          <Pressable
            onPress={() => {
              haptic('tap')
              navigate({ name: 'tires' })
            }}
            accessibilityRole="button"
            style={styles.backWheelsLink}
          >
            <Text style={styles.backWheelsLinkText}>Volver a las 4 ruedas</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Native Camera Modal */}
      <NativeCameraModal
        visible={Boolean(burstSteps && burstSteps.length > 0)}
        mode={burstSteps?.[0]?.mode ?? 'tire'}
        title={burstSteps?.[0]?.title ?? 'Flanco'}
        subtitle={WHEEL_NAMES[pos]}
        steps={burstSteps ?? undefined}
        stepStatus={status}
        stepNote={note}
        onStepCapture={(uri, step) => void handleStepCapture(uri, step)}
        onClose={() => setBurstSteps(null)}
      />

      {/* Tap-to-Zoom Proof Image Modal */}
      <Modal
        visible={Boolean(zoomUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomUri(null)}
      >
        <View style={styles.zoomModalRoot}>
          {zoomUri ? (
            <Image
              source={{ uri: zoomUri }}
              style={styles.zoomImage}
              resizeMode="contain"
            />
          ) : null}
          <Text style={styles.zoomLegend}>
            Rojo: contorno de la moneda de 1 € · Azul/verde: línea de la banda de rodadura.
          </Text>
          <Pressable
            onPress={() => setZoomUri(null)}
            style={({ pressed }) => [styles.zoomCloseBtn, pressed && styles.pressed]}
          >
            <Text style={styles.zoomCloseBtnText}>Cerrar vista ampliada</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  )
}

export default TireScanScreen

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
  },
  wheelTabs: {
    flexDirection: 'row',
    backgroundColor: COLORS.header,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  wheelTab: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    backgroundColor: 'rgba(255,255,255,0.1)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  wheelTabActive: {
    backgroundColor: COLORS.dark,
    borderWidth: 1.5,
    borderColor: COLORS.yellow,
  },
  wheelTabText: {
    color: 'rgba(255,255,255,0.78)',
    fontSize: 12,
    fontWeight: '700',
  },
  wheelTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 36,
    gap: 14,
  },
  noticeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 14,
  },
  noticeOk: {
    backgroundColor: COLORS.okBg,
  },
  noticeWarn: {
    backgroundColor: COLORS.warnBg,
  },
  noticeErr: {
    backgroundColor: COLORS.dangerBg,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  busyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.infoBg,
    padding: 12,
    borderRadius: 14,
  },
  busyBannerText: {
    color: COLORS.infoFg,
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTitle: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  confidenceText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  sidewallBtn: {
    height: 48,
    borderRadius: 13,
    backgroundColor: COLORS.dark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  sidewallBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  ageBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
  },
  ageBannerWarn: {
    backgroundColor: COLORS.warnBg,
  },
  ageBannerReplace: {
    backgroundColor: COLORS.dangerBg,
  },
  ageBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  vlmNotesBox: {
    backgroundColor: COLORS.warnBg,
    borderRadius: 11,
    padding: 10,
    gap: 6,
  },
  vlmNoteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  vlmNoteText: {
    flex: 1,
    color: COLORS.warnFg,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  optionalBadge: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  optionalBadgeText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  protocolNote: {
    color: '#3F4044',
    fontSize: 13,
    lineHeight: 18,
  },
  bothGroovesBtn: {
    height: 48,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    backgroundColor: COLORS.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bothGroovesBtnText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  grooveSection: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 12,
    gap: 10,
  },
  grooveControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  zoneTitle: {
    width: 74,
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  zoneCameraBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.yellow,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  zoneCameraBtnText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  mmInputWrap: {
    width: 76,
  },
  mmInput: {
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.dark,
    fontVariant: ['tabular-nums'],
  },
  grooveResultWrap: {
    gap: 7,
  },
  proofImageWrap: {
    height: 172,
    borderRadius: 12,
    backgroundColor: '#000000',
    overflow: 'hidden',
    position: 'relative',
  },
  proofImage: {
    width: '100%',
    height: '100%',
  },
  proofCaptionPill: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.74)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  proofCaptionText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  noCoinBanner: {
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: 8,
    backgroundColor: COLORS.dangerFg,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  noCoinBannerText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  readingMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  readingMmBold: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '800',
  },
  miniStatusChip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  miniStatusChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  methodText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '500',
  },
  warningItemText: {
    color: COLORS.warnFg,
    fontSize: 12,
    fontWeight: '700',
  },
  alignmentBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.warnBg,
    padding: 13,
    borderRadius: 14,
  },
  alignmentText: {
    flex: 1,
    color: COLORS.warnFg,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  primaryCta: {
    height: 56,
    borderRadius: 16,
    backgroundColor: COLORS.yellow,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  outlineCta: {
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    backgroundColor: COLORS.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  primaryCtaText: {
    color: COLORS.dark,
    fontSize: 17,
    fontWeight: '800',
  },
  backWheelsLink: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  backWheelsLinkText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  disabledBtn: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.76,
  },
  zoomModalRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 16,
  },
  zoomImage: {
    width: '100%',
    height: '72%',
    borderRadius: 14,
  },
  zoomLegend: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  zoomCloseBtn: {
    height: 48,
    paddingHorizontal: 24,
    borderRadius: 14,
    backgroundColor: COLORS.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomCloseBtnText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
})
