import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { api } from '../api'
import NativeCameraModal from '../components/NativeCameraModal'
import ScanHeaderNative from '../components/ScanHeaderNative'
import { useScan } from '../store'
import { COLORS } from '../theme'
import type { Lang, PlateState, ScreenRoute, TireDraft, TirePosition } from '../types'
import { haptic } from '../voice'

export interface PlateScreenProps {
  navigate?: (route: ScreenRoute) => void
}

const CLIENT_LANGS: Lang[] = ['es', 'ca', 'fr', 'pt', 'en']

function normPlate(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase()
}

function buildFreshTires(): Record<TirePosition, TireDraft> {
  return {
    FL: { position: 'FL', code: '', sidewall: null, grooves: {} },
    FR: { position: 'FR', code: '', sidewall: null, grooves: {} },
    RL: { position: 'RL', code: '', sidewall: null, grooves: {} },
    RR: { position: 'RR', code: '', sidewall: null, grooves: {} },
  }
}

interface BannerNotice {
  type: 'ok' | 'warn' | 'error'
  text: string
}

export function PlateScreen({ navigate: navProp }: PlateScreenProps = {}) {
  const scan = useScan()
  const { draft, setDraft: update, startClock } = scan
  const navigate = useCallback(
    (route: ScreenRoute) => {
      ;(navProp ?? scan.navigate)(route)
    },
    [navProp, scan.navigate],
  )

  const [cameraOpen, setCameraOpen] = useState<boolean>(() => !draft.plate.trim())
  const [reading, setReading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState<BannerNotice | null>(null)
  const [plateState, setPlateState] = useState<PlateState | null>(null)
  const [forceEntry, setForceEntry] = useState(false)
  const [clientOpen, setClientOpen] = useState<boolean>(
    () => Boolean(draft.clientName || draft.clientPhone),
  )

  const plateInputRef = useRef<React.ComponentRef<typeof TextInput>>(null)
  const clean = normPlate(draft.plate)
  const valid = clean.length >= 4
  const plateStateForRef = useRef<string | null>(null)
  const vehiclePlateRef = useRef<string>(clean)
  const touchedRef = useRef({ brand: false, model: false, clientName: false })

  // Query workshop entry/exit state whenever normalized plate changes
  useEffect(() => {
    setPlateState(null)
    plateStateForRef.current = null
    setForceEntry(false)
    if (clean.length < 4) return

    let cancelled = false
    const timer = setTimeout(() => {
      api
        .plateState(clean)
        .then((ps) => {
          if (cancelled) return
          plateStateForRef.current = clean
          setPlateState(ps)
        })
        .catch(() => {
          if (cancelled) return
          plateStateForRef.current = clean
          setPlateState(null)
        })
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [clean])

  const goesToExit = plateState?.next_step === 'exit' && !forceEntry
  const sinceLabel = plateState?.active_since
    ? new Date(plateState.active_since).toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'short',
      })
    : ''

  const handleManualPlateChange = (raw: string) => {
    const val = raw.toUpperCase()
    const nextClean = normPlate(val)
    if (nextClean === '' && vehiclePlateRef.current !== '') {
      vehiclePlateRef.current = ''
      touchedRef.current = { brand: false, model: false, clientName: false }
      update({
        plate: '',
        brand: '',
        model: '',
        color: '',
        mileageKm: null,
        clientName: '',
        clientPhone: '',
        tires: buildFreshTires(),
        damages: [],
        videoUrl: null,
        videoNotes: [],
        mechanicNotes: '',
        entryId: null,
        startedAt: null,
      })
      return
    }
    update({ plate: val })
  }

  const handleMileageChange = (raw: string) => {
    const digits = raw.replace(/[^\d]/g, '')
    if (!digits) {
      update({ mileageKm: null })
      return
    }
    const km = Number(digits)
    if (Number.isFinite(km)) {
      update({ mileageKm: km })
    }
  }

  const handleCapturePlate = async (uri: string) => {
    setCameraOpen(false)
    startClock()
    setReading(true)
    setNotice(null)

    try {
      const r = await api.analyzePlate(uri)
      if (!r.plate) {
        haptic('warning')
        setNotice({
          type: 'error',
          text: 'No se pudo leer la matrícula. Escríbela a mano o repite la foto más cerca y recta.',
        })
        setTimeout(() => plateInputRef.current?.focus(), 150)
        return
      }

      const nextClean = normPlate(r.plate)
      const switchedCar = Boolean(
        vehiclePlateRef.current && vehiclePlateRef.current !== nextClean,
      )
      vehiclePlateRef.current = nextClean

      if (switchedCar) {
        touchedRef.current = { brand: false, model: false, clientName: false }
        update({
          plate: r.plate.toUpperCase(),
          brand: r.brand || '',
          model: r.model || '',
          color: r.color ?? '',
          mileageKm: null,
          clientName: '',
          clientPhone: '',
          tires: buildFreshTires(),
          damages: [],
          videoUrl: null,
          videoNotes: [],
          mechanicNotes: '',
          entryId: null,
          startedAt: Date.now(),
        })
      } else {
        update({
          plate: r.plate.toUpperCase(),
          brand: draft.brand || r.brand || '',
          model: draft.model || r.model || '',
          color: r.color ?? draft.color,
        })
      }

      const confident = (r.confidence ?? 0) >= 0.7
      haptic(confident ? 'success' : 'warning')
      setNotice({
        type: confident ? 'ok' : 'warn',
        text: confident
          ? `Matrícula leída: ${r.plate.toUpperCase()}`
          : `Leída ${r.plate.toUpperCase()}: revísala antes de continuar.`,
      })
    } catch (e) {
      haptic('error')
      setNotice({
        type: 'error',
        text: `Error al leer la matrícula: ${(e as Error).message}`,
      })
    } finally {
      setReading(false)
    }
  }

  const handleNext = async () => {
    if (!valid || reading || submitting) return
    haptic('tap')
    startClock()

    let resolved = plateStateForRef.current === clean ? plateState : null
    if (plateStateForRef.current !== clean) {
      setSubmitting(true)
      try {
        resolved = await api.plateState(clean)
        plateStateForRef.current = clean
        setPlateState(resolved)
      } catch {
        resolved = null
        plateStateForRef.current = clean
      } finally {
        setSubmitting(false)
      }
    }

    const switchedCar = Boolean(
      vehiclePlateRef.current && vehiclePlateRef.current !== clean,
    )
    vehiclePlateRef.current = clean

    const nextBrand =
      (switchedCar && !touchedRef.current.brand ? '' : draft.brand) ||
      resolved?.brand ||
      ''
    const nextModel =
      (switchedCar && !touchedRef.current.model ? '' : draft.model) ||
      resolved?.model ||
      ''
    const nextClient =
      (switchedCar && !touchedRef.current.clientName ? '' : draft.clientName) ||
      resolved?.client_name ||
      ''

    const resetPatch = switchedCar
      ? {
          color: '',
          mileageKm: null,
          clientPhone: '',
          tires: buildFreshTires(),
          damages: [],
          videoUrl: null,
          videoNotes: [],
          mechanicNotes: '',
          startedAt: Date.now(),
        }
      : {}

    const isExit = resolved?.next_step === 'exit' && !forceEntry
    if (isExit && resolved) {
      update({
        ...resetPatch,
        kind: 'exit',
        entryId: resolved.active_entry_id ?? null,
        brand: nextBrand,
        model: nextModel,
        clientName: nextClient,
      })
      navigate({ name: 'video' })
    } else {
      update({
        ...resetPatch,
        kind: 'entry',
        entryId: null,
        brand: nextBrand,
        model: nextModel,
        clientName: nextClient,
      })
      navigate({ name: 'tires' })
    }
  }

  return (
    <View style={styles.screen}>
      <ScanHeaderNative
        back={{ name: 'home' }}
        step={goesToExit ? 'Salida · Paso 1 de 2' : 'Paso 1 de 4'}
        title="Coche y cliente"
        navigate={navigate}
      />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Status / VLM Notice */}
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
                name={
                  notice.type === 'ok'
                    ? 'checkmark-circle'
                    : notice.type === 'warn'
                      ? 'warning'
                      : 'alert-circle'
                }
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

          {/* Reading Plate Indicator */}
          {reading ? (
            <View style={styles.readingBanner}>
              <ActivityIndicator size="small" color={COLORS.infoFg} />
              <View style={styles.flex}>
                <Text style={styles.readingTitle}>Leyendo la matrícula…</Text>
                <Text style={styles.readingSub}>
                  Analizando foto. También puedes editarla a mano debajo.
                </Text>
              </View>
            </View>
          ) : null}

          {/* Camera Trigger Button */}
          <Pressable
            onPress={() => {
              haptic('tap')
              setCameraOpen(true)
            }}
            disabled={reading}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.scanPlateBtn,
              reading && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            <Ionicons name="camera" size={22} color="#FFFFFF" />
            <Text style={styles.scanPlateBtnText}>
              {draft.plate.trim()
                ? 'Volver a escanear matrícula'
                : 'Escanear matrícula con cámara'}
            </Text>
          </Pressable>

          {/* EU / Spanish License Plate Input */}
          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>MATRÍCULA (CÁMARA O MANUAL)</Text>
            <View style={styles.euPlateBox}>
              <View style={styles.euStrip}>
                <Text style={styles.euStars}>★</Text>
                <Text style={styles.euCode}>E</Text>
              </View>
              <TextInput
                ref={plateInputRef}
                value={draft.plate}
                onChangeText={handleManualPlateChange}
                placeholder="1256 MNP"
                placeholderTextColor="#B4B5B9"
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={12}
                style={styles.euPlateInput}
              />
              {draft.plate.length > 0 ? (
                <Pressable
                  onPress={() => handleManualPlateChange('')}
                  hitSlop={10}
                  style={styles.clearPlateBtn}
                >
                  <Ionicons name="close-circle" size={22} color={COLORS.muted} />
                </Pressable>
              ) : null}
            </View>
          </View>

          {/* Workshop State Banner (Entry vs Exit) */}
          {plateState ? (
            <View
              style={[
                styles.stateCard,
                goesToExit ? styles.stateCardExit : styles.stateCardEntry,
              ]}
            >
              <Ionicons
                name={goesToExit ? 'log-out-outline' : 'log-in-outline'}
                size={24}
                color={goesToExit ? COLORS.okFg : COLORS.infoFg}
              />
              <View style={styles.stateBody}>
                <Text
                  style={[
                    styles.stateTitle,
                    { color: goesToExit ? COLORS.okFg : COLORS.infoFg },
                  ]}
                >
                  {goesToExit
                    ? `En el taller${sinceLabel ? ` (entrada ${sinceLabel})` : ''}`
                    : plateState.known
                      ? 'Coche conocido · vuelve al taller'
                      : 'Coche nuevo'}
                </Text>
                <Text
                  style={[
                    styles.stateSub,
                    { color: goesToExit ? COLORS.okFg : COLORS.infoFg },
                  ]}
                >
                  {goesToExit
                    ? 'Al continuar irás directo a la SALIDA: Vídeo 360° para comparar daños nuevos.'
                    : 'Al continuar empieza una nueva ENTRADA: 4 ruedas, vídeo 360° y presupuesto.'}
                </Text>
                {plateState.next_step === 'exit' ? (
                  <Pressable
                    onPress={() => {
                      haptic('tap')
                      setForceEntry((v) => !v)
                    }}
                    style={styles.toggleModeBtn}
                  >
                    <Text
                      style={[
                        styles.toggleModeText,
                        { color: goesToExit ? COLORS.okFg : COLORS.infoFg },
                      ]}
                    >
                      {forceEntry ? 'Volver a modo salida' : 'No, es una nueva entrada'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Vehicle Details Card: Brand, Model, Mileage */}
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>DATOS DEL VEHÍCULO</Text>
            <View style={styles.twoCols}>
              <View style={styles.col}>
                <Text style={styles.inputLabel}>Marca</Text>
                <TextInput
                  value={draft.brand}
                  onChangeText={(v) => {
                    touchedRef.current.brand = true
                    update({ brand: v })
                  }}
                  placeholder="Renault"
                  placeholderTextColor="#A5A6AA"
                  style={styles.textInput}
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.inputLabel}>Modelo</Text>
                <TextInput
                  value={draft.model}
                  onChangeText={(v) => {
                    touchedRef.current.model = true
                    update({ model: v })
                  }}
                  placeholder="Clio"
                  placeholderTextColor="#A5A6AA"
                  style={styles.textInput}
                />
              </View>
            </View>

            <View style={styles.twoCols}>
              <View style={styles.col}>
                <Text style={styles.inputLabel}>Kilometraje (km)</Text>
                <TextInput
                  value={draft.mileageKm !== null ? String(draft.mileageKm) : ''}
                  onChangeText={handleMileageChange}
                  placeholder="64500"
                  placeholderTextColor="#A5A6AA"
                  keyboardType="number-pad"
                  maxLength={7}
                  style={styles.textInput}
                />
              </View>
              <View style={styles.col}>
                <Text style={styles.inputLabel}>Color</Text>
                <TextInput
                  value={draft.color}
                  onChangeText={(v) => update({ color: v })}
                  placeholder="Blanco"
                  placeholderTextColor="#A5A6AA"
                  style={styles.textInput}
                />
              </View>
            </View>
          </View>

          {/* Optional Client Accordion Card */}
          <View style={styles.card}>
            <Pressable
              onPress={() => {
                haptic('tap')
                setClientOpen((o) => !o)
              }}
              style={styles.accordionHeader}
            >
              <Text style={styles.sectionTitle}>DATOS DEL CLIENTE (OPCIONAL)</Text>
              <Ionicons
                name={clientOpen ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={COLORS.muted}
              />
            </Pressable>

            {clientOpen ? (
              <View style={styles.accordionBody}>
                <View>
                  <Text style={styles.inputLabel}>Nombre del cliente</Text>
                  <TextInput
                    value={draft.clientName}
                    onChangeText={(v) => {
                      touchedRef.current.clientName = true
                      update({ clientName: v })
                    }}
                    placeholder="Nombre y apellidos"
                    placeholderTextColor="#A5A6AA"
                    style={styles.textInput}
                  />
                </View>

                <View>
                  <Text style={styles.inputLabel}>Teléfono (WhatsApp)</Text>
                  <TextInput
                    value={draft.clientPhone}
                    onChangeText={(v) => update({ clientPhone: v })}
                    placeholder="+34 600 000 000"
                    placeholderTextColor="#A5A6AA"
                    keyboardType="phone-pad"
                    style={styles.textInput}
                  />
                </View>

                <View>
                  <Text style={styles.inputLabel}>Idioma del cliente</Text>
                  <View style={styles.langRow}>
                    {CLIENT_LANGS.map((l) => {
                      const active = draft.language === l
                      return (
                        <Pressable
                          key={l}
                          onPress={() => {
                            haptic('tap')
                            update({ language: l })
                          }}
                          style={[styles.langPill, active && styles.langPillActive]}
                        >
                          <Text
                            style={[
                              styles.langPillText,
                              active && styles.langPillTextActive,
                            ]}
                          >
                            {l.toUpperCase()}
                          </Text>
                        </Pressable>
                      )
                    })}
                  </View>
                </View>
              </View>
            ) : null}
          </View>

          {/* Primary Continue CTA */}
          <Pressable
            onPress={() => void handleNext()}
            disabled={!valid || reading || submitting}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.primaryCta,
              (!valid || reading || submitting) && styles.disabledCta,
              pressed && styles.pressed,
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={COLORS.dark} />
            ) : null}
            <Text style={styles.primaryCtaText}>
              {goesToExit ? 'Siguiente: Vídeo 360° de salida' : 'Siguiente: Neumáticos'}
            </Text>
            {!submitting ? (
              <Ionicons name="arrow-forward" size={20} color={COLORS.dark} />
            ) : null}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <NativeCameraModal
        visible={cameraOpen}
        mode="plate"
        title="Escanear matrícula"
        subtitle="Paso 1 de 4"
        onCapture={(uri) => void handleCapturePlate(uri)}
        onClose={() => setCameraOpen(false)}
        onManual={() => {
          setCameraOpen(false)
          setTimeout(() => plateInputRef.current?.focus(), 200)
        }}
      />
    </View>
  )
}

export default PlateScreen

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  flex: {
    flex: 1,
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
  readingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.infoBg,
    padding: 14,
    borderRadius: 16,
  },
  readingTitle: {
    color: COLORS.infoFg,
    fontSize: 15,
    fontWeight: '800',
  },
  readingSub: {
    color: COLORS.infoFg,
    fontSize: 13,
    marginTop: 1,
  },
  scanPlateBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: COLORS.dark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  scanPlateBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  euPlateBox: {
    height: 66,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: COLORS.dark,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  euStrip: {
    width: 34,
    height: '100%',
    backgroundColor: '#003399',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  euStars: {
    color: COLORS.yellow,
    fontSize: 11,
  },
  euCode: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  euPlateInput: {
    flex: 1,
    height: '100%',
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 3,
    color: COLORS.dark,
    fontVariant: ['tabular-nums'],
    paddingHorizontal: 10,
  },
  clearPlateBtn: {
    paddingRight: 12,
  },
  stateCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 14,
    borderRadius: 16,
  },
  stateCardExit: {
    backgroundColor: COLORS.okBg,
  },
  stateCardEntry: {
    backgroundColor: COLORS.infoBg,
  },
  stateBody: {
    flex: 1,
    gap: 4,
  },
  stateTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  stateSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  toggleModeBtn: {
    alignSelf: 'flex-start',
    paddingTop: 4,
  },
  toggleModeText: {
    fontSize: 13,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 15,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  twoCols: {
    flexDirection: 'row',
    gap: 10,
  },
  col: {
    flex: 1,
    gap: 5,
  },
  inputLabel: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  textInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.dark,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accordionBody: {
    gap: 12,
    paddingTop: 4,
  },
  langRow: {
    flexDirection: 'row',
    gap: 8,
  },
  langPill: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  langPillActive: {
    backgroundColor: COLORS.dark,
    borderColor: COLORS.dark,
  },
  langPillText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '800',
  },
  langPillTextActive: {
    color: '#FFFFFF',
  },
  primaryCta: {
    marginTop: 6,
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
  disabledCta: {
    opacity: 0.4,
  },
  disabledBtn: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.78,
  },
})
