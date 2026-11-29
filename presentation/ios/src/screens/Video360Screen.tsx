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
import * as ImagePicker from 'expo-image-picker'
import { Ionicons } from '@expo/vector-icons'
import { api, mediaUrl } from '../api'
import ScanHeaderNative from '../components/ScanHeaderNative'
import { useScan } from '../store'
import { COLORS } from '../theme'
import type { Damage, ScreenRoute } from '../types'
import { haptic, say, sayDamageCount } from '../voice'

export interface Video360ScreenProps {
  navigate?: (route: ScreenRoute) => void
}

const DAMAGE_ZONES: { id: string; label: string }[] = [
  { id: 'front_bumper', label: 'Paragolpes delantero' },
  { id: 'rear_bumper', label: 'Paragolpes trasero' },
  { id: 'hood', label: 'Capó' },
  { id: 'roof', label: 'Techo' },
  { id: 'trunk', label: 'Maletero / portón' },
  { id: 'front_left_door', label: 'Puerta del. izq.' },
  { id: 'front_right_door', label: 'Puerta del. dcha.' },
  { id: 'rear_left_door', label: 'Puerta tras. izq.' },
  { id: 'rear_right_door', label: 'Puerta tras. dcha.' },
  { id: 'left_fender', label: 'Aleta izquierda' },
  { id: 'right_fender', label: 'Aleta derecha' },
  { id: 'windshield', label: 'Parabrisas / lunas' },
  { id: 'mirror', label: 'Retrovisor' },
  { id: 'wheel_rim', label: 'Llanta' },
  { id: 'other', label: 'Otra zona' },
]

const ZONE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  DAMAGE_ZONES.map((z) => [z.id, z.label]),
)

const SEVERITY_CONFIG: Record<
  Damage['severity'],
  { label: string; bg: string; fg: string }
> = {
  high: { label: 'Gravedad alta', bg: COLORS.dangerBg, fg: COLORS.dangerFg },
  medium: { label: 'Gravedad media', bg: COLORS.replaceBg, fg: COLORS.replaceFg },
  low: { label: 'Gravedad baja', bg: '#EDEDEA', fg: '#3F4044' },
}

export function Video360Screen({ navigate: navProp }: Video360ScreenProps = {}) {
  const scan = useScan()
  const { draft, setDraft: update, startClock } = scan
  const navigate = useCallback(
    (route: ScreenRoute) => {
      ;(navProp ?? scan.navigate)(route)
    },
    [navProp, scan.navigate],
  )

  const videoJobRef = useRef(0)
  const mountedRef = useRef(true)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dismissed, setDismissed] = useState<Damage[]>([])
  const [zoomFrameUri, setZoomFrameUri] = useState<string | null>(null)

  // Manual damage form state
  const [addingManual, setAddingManual] = useState(false)
  const [mZone, setMZone] = useState<string>(DAMAGE_ZONES[0].id)
  const [mDesc, setMDesc] = useState('')
  const [mSev, setMSev] = useState<Damage['severity']>('medium')
  const [mLocalPreview, setMLocalPreview] = useState<string | null>(null)
  const [mRemoteFrame, setMRemoteFrame] = useState<string | null>(null)
  const [mUploadingPhoto, setMUploadingPhoto] = useState(false)
  const [mPhotoError, setMPhotoError] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      videoJobRef.current += 1
    }
  }, [])

  useEffect(() => {
    if (!draft.damages.length) {
      say('video_start')
    }
  }, [])

  const processVideoUri = async (uri: string) => {
    const jobId = ++videoJobRef.current
    startClock()
    setBusy(true)
    setError(null)
    say('video_busy')

    try {
      const r = await api.analyzeVideo(uri)
      if (!mountedRef.current || videoJobRef.current !== jobId) return

      const incoming: Damage[] = Array.isArray(r.damages) ? r.damages : []
      const manualOnes = draft.damages.filter(
        (d) => d.video_second === null || d.video_second === undefined,
      )
      const maxNum = Math.max(0, ...incoming.map((d) => d.number))
      const mergedDamages: Damage[] = manualOnes.length
        ? [
            ...incoming,
            ...manualOnes.map((d, i) => ({ ...d, number: maxNum + i + 1 })),
          ]
        : incoming

      const vehicleStr = typeof r.vehicle === 'string' ? r.vehicle.trim() : ''
      const vParts = vehicleStr ? vehicleStr.split(/\s+/) : []

      update({
        videoUrl: uri,
        damages: mergedDamages,
        videoNotes: Array.isArray(r.notes) ? r.notes : [],
        brand: draft.brand || vParts[0] || '',
        model: draft.model || vParts.slice(1).join(' ') || '',
      })
      setDismissed([])

      haptic(incoming.length > 0 ? 'warning' : 'success')
      sayDamageCount(incoming.length)

      const videoPlate = (r.plate ?? '').replace(/[\s-]/g, '').toUpperCase()
      const typedPlate = draft.plate.replace(/[\s-]/g, '').toUpperCase()
      if (videoPlate && typedPlate && videoPlate !== typedPlate) {
        setError(
          `En el vídeo se detectó la matrícula ${videoPlate}, pero figura ${draft.plate.toUpperCase()}. Compruébalo.`,
        )
      }
    } catch (e) {
      if (!mountedRef.current || videoJobRef.current !== jobId) return
      haptic('error')
      say('video_error')
      setError(`No se pudo analizar el vídeo: ${(e as Error).message}`)
    } finally {
      if (mountedRef.current && videoJobRef.current === jobId) {
        setBusy(false)
      }
    }
  }

  const handleRecordVideo = async () => {
    if (busy) return
    haptic('tap')
    setError(null)
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync()
      if (!perm.granted) {
        setError(
          'Permiso de cámara denegado. Actívalo en Ajustes de iOS o elige un vídeo de tu galería.',
        )
        return
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'],
        videoMaxDuration: 60,
        videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
      })
      if (!res.canceled && res.assets?.[0]?.uri) {
        await processVideoUri(res.assets[0].uri)
      }
    } catch (e) {
      haptic('error')
      setError(`No se pudo abrir la cámara de vídeo: ${(e as Error).message}`)
    }
  }

  const handlePickVideo = async () => {
    if (busy) return
    haptic('tap')
    setError(null)
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
      })
      if (!res.canceled && res.assets?.[0]?.uri) {
        await processVideoUri(res.assets[0].uri)
      }
    } catch (e) {
      haptic('error')
      setError(`No se pudo abrir Fotos / Galería: ${(e as Error).message}`)
    }
  }

  const handleCancelVideo = () => {
    haptic('tap')
    videoJobRef.current += 1
    setBusy(false)
  }

  const toggleConfirmDamage = (num: number) => {
    haptic('tap')
    update({
      damages: draft.damages.map((d) =>
        d.number === num
          ? { ...d, status: d.status === 'confirmed' ? 'pending' : 'confirmed' }
          : d,
      ),
    })
  }

  const dismissDamage = (dmg: Damage) => {
    haptic('tap')
    setDismissed((prev) => [dmg, ...prev.filter((x) => x.number !== dmg.number)])
    update({
      damages: draft.damages.filter((d) => d.number !== dmg.number),
    })
  }

  const restoreDamage = (dmg: Damage) => {
    haptic('tap')
    setDismissed((prev) => prev.filter((x) => x.number !== dmg.number))
    const nextDamages = [...draft.damages, { ...dmg, status: 'pending' as const }].sort(
      (a, b) => a.number - b.number,
    )
    update({ damages: nextDamages })
  }

  // Manual damage photo upload (Camera or Gallery)
  const uploadDamagePhotoUri = async (uri: string) => {
    setMLocalPreview(uri)
    setMRemoteFrame(null)
    setMPhotoError(null)
    setMUploadingPhoto(true)
    try {
      const res = await api.uploadPhoto(uri)
      if (!mountedRef.current) return
      setMRemoteFrame(res.frame || null)
      haptic('success')
    } catch (e) {
      if (!mountedRef.current) return
      haptic('error')
      setMPhotoError(`No se pudo subir la foto: ${(e as Error).message}`)
    } finally {
      if (mountedRef.current) setMUploadingPhoto(false)
    }
  }

  const handleManualCameraPhoto = async () => {
    haptic('tap')
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync()
      if (!perm.granted) {
        setMPhotoError('Permiso de cámara denegado.')
        return
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      })
      if (!res.canceled && res.assets?.[0]?.uri) {
        await uploadDamagePhotoUri(res.assets[0].uri)
      }
    } catch (e) {
      setMPhotoError((e as Error).message)
    }
  }

  const handleManualGalleryPhoto = async () => {
    haptic('tap')
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
      })
      if (!res.canceled && res.assets?.[0]?.uri) {
        await uploadDamagePhotoUri(res.assets[0].uri)
      }
    } catch (e) {
      setMPhotoError((e as Error).message)
    }
  }

  const clearManualForm = () => {
    setMDesc('')
    setMLocalPreview(null)
    setMRemoteFrame(null)
    setMPhotoError(null)
  }

  const handleSaveManualDamage = () => {
    haptic('success')
    const allNums = [...draft.damages, ...dismissed].map((d) => d.number)
    const nextNum = Math.max(0, ...allNums) + 1
    const cleanDesc = mDesc.replace(/\s+/g, ' ').trim()

    const newDamage: Damage = {
      number: nextNum,
      zone: mZone,
      damage_type: 'manual',
      description: cleanDesc || 'Daño anotado por el mecánico',
      severity: mSev,
      video_second: null,
      frame: mRemoteFrame,
      confidence: 1,
      status: 'confirmed',
    }

    update({ damages: [...draft.damages, newDamage] })
    clearManualForm()
    setAddingManual(false)
  }

  const formatTimestamp = (sec: number) => {
    const m = Math.floor(sec / 60)
    const s = String(Math.round(sec % 60)).padStart(2, '0')
    return `${m}:${s}`
  }

  return (
    <View style={styles.screen}>
      <ScanHeaderNative
        back={draft.kind === 'exit' ? { name: 'plate' } : { name: 'summary' }}
        step={draft.kind === 'exit' ? 'Salida · Paso 2 de 2' : 'Paso 3 de 4'}
        title={draft.kind === 'exit' ? 'Vídeo 360° de salida' : 'Vídeo 360°: daños'}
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
          {draft.kind === 'exit' ? (
            <View style={styles.exitInfoBanner}>
              <Ionicons name="shield-checkmark-outline" size={20} color={COLORS.infoFg} />
              <Text style={styles.exitInfoText}>
                Salida: graba la vuelta completa al vehículo. El servidor lo comparará con la
                entrada y marcará cualquier daño nuevo antes de entregar.
              </Text>
            </View>
          ) : null}

          <View style={styles.helpCard}>
            <Text style={styles.helpText}>
              Camina despacio alrededor del coche a 1–2 metros empezando por el frontal. La IA
              extrae fotogramas, localiza daños previos y registra el segundo exacto.
            </Text>
          </View>

          {/* 1) Record 360 Video with Native iOS Camera (Medium = fast ~10MB .mov) */}
          <Pressable
            onPress={() => void handleRecordVideo()}
            disabled={busy}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.recordCameraBtn,
              busy && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="videocam" size={22} color={COLORS.yellow} />
            )}
            <Text style={styles.recordCameraBtnText}>
              {busy
                ? 'Analizando el vídeo 360°…'
                : draft.damages.length > 0 || draft.videoUrl
                  ? 'Volver a grabar vídeo 360° con la cámara'
                  : 'Grabar vídeo 360° con la cámara'}
            </Text>
          </Pressable>

          {/* Upload / AI Analysis Spinner Card OR 2) Gallery Video Picker Button */}
          {busy ? (
            <View style={styles.analyzingCard}>
              <ActivityIndicator size="large" color={COLORS.dark} />
              <Text style={styles.analyzingTitle}>Subiendo y analizando con IA…</Text>
              <Text style={styles.analyzingSub}>
                Suele tardar entre 30 s y 2 min. Puedes ir preparando el vehículo.
              </Text>
              <Pressable
                onPress={handleCancelVideo}
                accessibilityRole="button"
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={17} color={COLORS.dark} />
                <Text style={styles.cancelBtnText}>Cancelar análisis</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => void handlePickVideo()}
              accessibilityRole="button"
              style={({ pressed }) => [styles.galleryVideoBtn, pressed && styles.pressed]}
            >
              <Ionicons name="film-outline" size={20} color={COLORS.dark} />
              <Text style={styles.galleryVideoBtnText}>
                Elegir vídeo de Fotos / Galería
              </Text>
            </Pressable>
          )}

          {error ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={20} color={COLORS.dangerFg} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {/* Detected Damages List */}
          {draft.damages.length > 0 ? (
            <View style={styles.damageSection}>
              <Text style={styles.sectionHeading}>
                {draft.damages.length === 1
                  ? '1 DAÑO REGISTRADO'
                  : `${draft.damages.length} DAÑOS REGISTRADOS`}
              </Text>

              {draft.damages.map((d) => {
                const frameUri = mediaUrl(d.frame)
                const sev = SEVERITY_CONFIG[d.severity] ?? SEVERITY_CONFIG.medium
                const confirmed = d.status === 'confirmed'
                return (
                  <View key={d.number} style={styles.damageCard}>
                    <Pressable
                      onPress={() => {
                        if (frameUri) {
                          haptic('tap')
                          setZoomFrameUri(frameUri)
                        }
                      }}
                      disabled={!frameUri}
                      style={styles.thumbBox}
                    >
                      {frameUri ? (
                        <Image
                          source={{ uri: frameUri }}
                          style={styles.thumbImage}
                          resizeMode="cover"
                        />
                      ) : (
                        <View style={styles.thumbPlaceholder}>
                          <Ionicons name="car-outline" size={26} color="rgba(255,255,255,0.65)" />
                        </View>
                      )}
                      {typeof d.video_second === 'number' ? (
                        <View style={styles.timeBadge}>
                          <Text style={styles.timeBadgeText}>
                            {formatTimestamp(d.video_second)}
                          </Text>
                        </View>
                      ) : null}
                    </Pressable>

                    <View style={styles.damageBody}>
                      <Text style={styles.damageTitle}>
                        <Text style={styles.damageNum}>#{d.number} </Text>
                        {ZONE_LABEL_MAP[d.zone] ?? d.zone}
                      </Text>
                      <Text style={styles.damageDesc}>{d.description}</Text>

                      <View style={styles.chipsRow}>
                        <View style={[styles.sevChip, { backgroundColor: sev.bg }]}>
                          <Text style={[styles.sevChipText, { color: sev.fg }]}>
                            {sev.label}
                          </Text>
                        </View>
                        {!confirmed ? (
                          <View
                            style={[styles.sevChip, { backgroundColor: COLORS.warnBg }]}
                          >
                            <Text style={[styles.sevChipText, { color: COLORS.warnFg }]}>
                              Por verificar
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.damageActions}>
                        <Pressable
                          onPress={() => toggleConfirmDamage(d.number)}
                          style={[
                            styles.confirmBtn,
                            confirmed ? styles.confirmBtnDone : styles.confirmBtnIdle,
                          ]}
                        >
                          <Ionicons
                            name={confirmed ? 'checkmark-circle' : 'checkmark'}
                            size={15}
                            color="#FFFFFF"
                          />
                          <Text style={styles.confirmBtnText}>
                            {confirmed ? 'Confirmado' : 'Confirmar'}
                          </Text>
                        </Pressable>

                        <Pressable
                          onPress={() => dismissDamage(d)}
                          style={styles.dismissBtn}
                        >
                          <Text style={styles.dismissBtnText}>Descartar</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                )
              })}
            </View>
          ) : null}

          {/* Dismissed Damages (Restorable in Session) */}
          {dismissed.length > 0 ? (
            <View style={styles.dismissedSection}>
              <Text style={styles.sectionHeading}>
                DESCARTADOS ({dismissed.length})
              </Text>
              {dismissed.map((d) => (
                <View key={`dis-${d.number}`} style={styles.dismissedRow}>
                  <Text style={styles.dismissedLabel} numberOfLines={1}>
                    #{d.number} {ZONE_LABEL_MAP[d.zone] ?? d.zone} · {d.description}
                  </Text>
                  <Pressable
                    onPress={() => restoreDamage(d)}
                    style={styles.restoreBtn}
                  >
                    <Text style={styles.restoreBtnText}>Recuperar</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {/* Manual Damage Card */}
          {addingManual ? (
            <View style={styles.manualCard}>
              <View style={styles.manualHeader}>
                <Text style={styles.sectionHeading}>AÑADIR DAÑO MANUAL</Text>
                <Pressable
                  onPress={() => {
                    clearManualForm()
                    setAddingManual(false)
                  }}
                  hitSlop={10}
                >
                  <Ionicons name="close" size={20} color={COLORS.muted} />
                </Pressable>
              </View>

              <View style={styles.manualField}>
                <Text style={styles.fieldLabel}>Zona del vehículo</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.zonePillsScroll}
                >
                  {DAMAGE_ZONES.map((z) => {
                    const active = mZone === z.id
                    return (
                      <Pressable
                        key={z.id}
                        onPress={() => {
                          haptic('tap')
                          setMZone(z.id)
                        }}
                        style={[styles.zonePill, active && styles.zonePillActive]}
                      >
                        <Text
                          style={[
                            styles.zonePillText,
                            active && styles.zonePillTextActive,
                          ]}
                        >
                          {z.label}
                        </Text>
                      </Pressable>
                    )
                  })}
                </ScrollView>
              </View>

              <View style={styles.manualField}>
                <Text style={styles.fieldLabel}>Descripción</Text>
                <TextInput
                  value={mDesc}
                  onChangeText={setMDesc}
                  placeholder="Rayada, golpe, piloto roto…"
                  placeholderTextColor="#A5A6AA"
                  style={styles.manualInput}
                />
              </View>

              <View style={styles.manualField}>
                <Text style={styles.fieldLabel}>Gravedad</Text>
                <View style={styles.sevSegment}>
                  {(['low', 'medium', 'high'] as const).map((sv) => {
                    const active = mSev === sv
                    return (
                      <Pressable
                        key={sv}
                        onPress={() => {
                          haptic('tap')
                          setMSev(sv)
                        }}
                        style={[styles.sevSegBtn, active && styles.sevSegBtnActive]}
                      >
                        <Text
                          style={[
                            styles.sevSegText,
                            active && styles.sevSegTextActive,
                          ]}
                        >
                          {sv === 'low' ? 'Baja' : sv === 'medium' ? 'Media' : 'Alta'}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </View>

              <View style={styles.manualField}>
                <Text style={styles.fieldLabel}>Foto del daño (opcional)</Text>
                {mLocalPreview ? (
                  <View style={styles.photoPreviewRow}>
                    <View style={styles.thumbBox}>
                      <Image
                        source={{ uri: mLocalPreview }}
                        style={styles.thumbImage}
                        resizeMode="cover"
                      />
                      {mUploadingPhoto ? (
                        <View style={styles.photoUploadingOverlay}>
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        </View>
                      ) : null}
                    </View>
                    <View style={styles.photoPreviewActions}>
                      <Text style={styles.photoStatusText}>
                        {mUploadingPhoto
                          ? 'Subiendo foto al servidor…'
                          : mRemoteFrame
                            ? '✓ Foto subida correctamente'
                            : 'Foto lista'}
                      </Text>
                      <View style={styles.photoBtnsInline}>
                        <Pressable
                          onPress={() => void handleManualCameraPhoto()}
                          style={styles.smallOutlineBtn}
                        >
                          <Text style={styles.smallOutlineBtnText}>Cambiar</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => {
                            setMLocalPreview(null)
                            setMRemoteFrame(null)
                            setMPhotoError(null)
                          }}
                          style={styles.smallOutlineBtn}
                        >
                          <Ionicons name="trash-outline" size={16} color={COLORS.dangerFg} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ) : (
                  <View style={styles.photoAttachRow}>
                    <Pressable
                      onPress={() => void handleManualCameraPhoto()}
                      style={({ pressed }) => [
                        styles.photoAttachBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons name="camera-outline" size={18} color={COLORS.dark} />
                      <Text style={styles.photoAttachText}>Hacer foto</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void handleManualGalleryPhoto()}
                      style={({ pressed }) => [
                        styles.photoAttachBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Ionicons name="images-outline" size={18} color={COLORS.dark} />
                      <Text style={styles.photoAttachText}>Galería</Text>
                    </Pressable>
                  </View>
                )}

                {mPhotoError ? (
                  <Text style={styles.photoErrorText}>{mPhotoError}</Text>
                ) : null}
              </View>

              <View style={styles.manualFooterRow}>
                <Pressable
                  onPress={handleSaveManualDamage}
                  disabled={mUploadingPhoto}
                  style={({ pressed }) => [
                    styles.saveManualBtn,
                    mUploadingPhoto && styles.disabledBtn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.saveManualBtnText}>Añadir daño</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    clearManualForm()
                    setAddingManual(false)
                  }}
                  style={styles.cancelManualBtn}
                >
                  <Text style={styles.cancelManualBtnText}>Cerrar</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              onPress={() => {
                haptic('tap')
                setAddingManual(true)
              }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.openManualBtn, pressed && styles.pressed]}
            >
              <Ionicons name="add-circle-outline" size={20} color={COLORS.dark} />
              <Text style={styles.openManualBtnText}>Añadir daño manual</Text>
            </Pressable>
          )}

          {/* Primary Bottom CTA */}
          <View style={styles.bottomCtas}>
            <Pressable
              onPress={() => {
                haptic('tap')
                navigate({ name: 'send' })
              }}
              disabled={busy}
              accessibilityRole="button"
              style={({ pressed }) => [
                draft.damages.length > 0 || draft.videoUrl
                  ? styles.primaryCta
                  : styles.outlineCta,
                busy && styles.disabledBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.primaryCtaText}>
                {draft.damages.length > 0 || draft.videoUrl
                  ? 'Siguiente: Enviar a recepción'
                  : 'Saltar vídeo y enviar a recepción'}
              </Text>
              <Ionicons name="arrow-forward" size={20} color={COLORS.dark} />
            </Pressable>

            {draft.kind === 'entry' ? (
              <Pressable
                onPress={() => {
                  haptic('tap')
                  navigate({ name: 'summary' })
                }}
                disabled={busy}
                style={styles.summaryLink}
              >
                <Text style={styles.summaryLinkText}>
                  Volver al resumen de neumáticos
                </Text>
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Fullscreen Damage Frame Preview Modal */}
      <Modal
        visible={Boolean(zoomFrameUri)}
        transparent
        animationType="fade"
        onRequestClose={() => setZoomFrameUri(null)}
      >
        <View style={styles.zoomModalRoot}>
          {zoomFrameUri ? (
            <Image
              source={{ uri: zoomFrameUri }}
              style={styles.zoomImage}
              resizeMode="contain"
            />
          ) : null}
          <Pressable
            onPress={() => setZoomFrameUri(null)}
            style={styles.zoomCloseBtn}
          >
            <Text style={styles.zoomCloseBtnText}>Cerrar foto</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  )
}

export default Video360Screen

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
    paddingBottom: 36,
    gap: 13,
  },
  exitInfoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: COLORS.infoBg,
    padding: 13,
    borderRadius: 14,
  },
  exitInfoText: {
    flex: 1,
    color: COLORS.infoFg,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  helpCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  helpText: {
    color: '#3F4044',
    fontSize: 13,
    lineHeight: 19,
  },
  recordCameraBtn: {
    height: 56,
    borderRadius: 16,
    backgroundColor: COLORS.dark,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  recordCameraBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  galleryVideoBtn: {
    height: 50,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    backgroundColor: COLORS.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  galleryVideoBtnText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  analyzingCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 20,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  analyzingTitle: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '800',
    marginTop: 4,
  },
  analyzingSub: {
    color: COLORS.muted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  cancelBtn: {
    marginTop: 6,
    height: 40,
    paddingHorizontal: 16,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  cancelBtnText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '800',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.dangerBg,
    padding: 13,
    borderRadius: 14,
  },
  errorText: {
    flex: 1,
    color: COLORS.dangerFg,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  damageSection: {
    gap: 10,
  },
  sectionHeading: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    paddingHorizontal: 2,
  },
  damageCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  thumbBox: {
    width: 96,
    height: 84,
    borderRadius: 10,
    backgroundColor: '#363C49',
    overflow: 'hidden',
    position: 'relative',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  thumbPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeBadge: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  timeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  damageBody: {
    flex: 1,
    gap: 5,
  },
  damageTitle: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  damageNum: {
    color: COLORS.dangerSolid,
  },
  damageDesc: {
    color: '#3F4044',
    fontSize: 13,
    lineHeight: 18,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sevChip: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sevChipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  damageActions: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 3,
  },
  confirmBtn: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  confirmBtnIdle: {
    backgroundColor: COLORS.dark,
  },
  confirmBtnDone: {
    backgroundColor: COLORS.okFg,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  dismissBtn: {
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissBtnText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '700',
  },
  dismissedSection: {
    gap: 6,
  },
  dismissedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.65)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dismissedLabel: {
    flex: 1,
    color: COLORS.muted,
    fontSize: 13,
  },
  restoreBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.card,
  },
  restoreBtnText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '700',
  },
  openManualBtn: {
    height: 48,
    borderRadius: 15,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.dark,
    backgroundColor: COLORS.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  openManualBtnText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  manualCard: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 15,
    gap: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  manualHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  manualField: {
    gap: 6,
  },
  fieldLabel: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  zonePillsScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  zonePill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  zonePillActive: {
    backgroundColor: COLORS.dark,
    borderColor: COLORS.dark,
  },
  zonePillText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  zonePillTextActive: {
    color: '#FFFFFF',
  },
  manualInput: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 15,
    color: COLORS.dark,
  },
  sevSegment: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  sevSegBtn: {
    flex: 1,
    height: 38,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sevSegBtnActive: {
    backgroundColor: COLORS.dark,
  },
  sevSegText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '800',
  },
  sevSegTextActive: {
    color: '#FFFFFF',
  },
  photoAttachRow: {
    flexDirection: 'row',
    gap: 8,
  },
  photoAttachBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.borderStrong,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoAttachText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  photoPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  photoUploadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreviewActions: {
    flex: 1,
    gap: 8,
  },
  photoStatusText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  photoBtnsInline: {
    flexDirection: 'row',
    gap: 8,
  },
  smallOutlineBtn: {
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineBtnText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '700',
  },
  photoErrorText: {
    color: COLORS.dangerFg,
    fontSize: 12,
    fontWeight: '700',
  },
  manualFooterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 2,
  },
  saveManualBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: COLORS.dark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveManualBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  cancelManualBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelManualBtnText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  bottomCtas: {
    marginTop: 'auto',
    paddingTop: 8,
    gap: 8,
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
  },
  primaryCtaText: {
    color: COLORS.dark,
    fontSize: 17,
    fontWeight: '800',
  },
  summaryLink: {
    paddingVertical: 6,
    alignItems: 'center',
  },
  summaryLinkText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  disabledBtn: {
    opacity: 0.5,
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
    height: '75%',
    borderRadius: 14,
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
