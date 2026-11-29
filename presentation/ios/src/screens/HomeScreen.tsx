import React, { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS } from '../theme'
import type { ActiveCar, CarStatus, Lang, ScanDraft } from '../types'
import { api } from '../api'
import { haptic } from '../voice'
import { POSITIONS, groovesDone, sidewallDone, tireDone, useScan } from '../store'

const CYCLE_STATUSES: CarStatus[] = ['registered', 'in_progress', 'ready']

const COPY: Record<
  Lang,
  {
    role: string
    morning: string
    afternoon: string
    evening: string
    continueScan: (plate: string) => string
    entryLabel: string
    exitLabel: string
    tiresProgress: (n: number) => string
    damagesCount: (n: number) => string
    open: string
    scanCar: string
    scanCarSub: string
    workshopCars: string
    noCars: string
    offline: string
    tiresToChange: (n: number) => string
    exit360: string
    redoExit360: string
    status: Record<CarStatus, string>
  }
> = {
  es: {
    role: 'Taller Rodi',
    morning: 'Buenos días',
    afternoon: 'Buenas tardes',
    evening: 'Buenas noches',
    continueScan: (p) => `Seguir con la revisión (${p})`,
    entryLabel: 'Recepción',
    exitLabel: 'Salida 360°',
    tiresProgress: (n) => `${n}/4 neumáticos`,
    damagesCount: (n) => `${n} daños`,
    open: 'Continuar',
    scanCar: 'Escanear coche',
    scanCarSub: 'Matrícula · 4 neumáticos · Vídeo 360° con IA',
    workshopCars: 'Coches en el taller',
    noCars: 'No hay coches activos en el taller ahora mismo.',
    offline: 'No se pudo cargar la lista del taller',
    tiresToChange: (n) => `${n} a cambiar`,
    exit360: 'Salida 360°',
    redoExit360: 'Repetir Salida 360°',
    status: {
      registered: 'Registrado',
      in_progress: 'En taller',
      ready: 'Listo',
      delivered: 'Entregado',
      rejected: 'Rechazado',
    },
  },
  ca: {
    role: 'Taller Rodi',
    morning: 'Bon dia',
    afternoon: 'Bona tarda',
    evening: 'Bona nit',
    continueScan: (p) => `Seguir amb la revisió (${p})`,
    entryLabel: 'Recepció',
    exitLabel: 'Sortida 360°',
    tiresProgress: (n) => `${n}/4 pneumàtics`,
    damagesCount: (n) => `${n} danys`,
    open: 'Continuar',
    scanCar: 'Escanejar cotxe',
    scanCarSub: 'Matrícula · 4 pneumàtics · Vídeo 360° amb IA',
    workshopCars: 'Cotxes al taller',
    noCars: 'No hi ha cotxes actius al taller ara mateix.',
    offline: 'No s’ha pogut carregar la llista del taller',
    tiresToChange: (n) => `${n} per canviar`,
    exit360: 'Sortida 360°',
    redoExit360: 'Repetir Sortida 360°',
    status: {
      registered: 'Registrat',
      in_progress: 'Al taller',
      ready: 'Llest',
      delivered: 'Lliurat',
      rejected: 'Rebutjat',
    },
  },
  en: {
    role: 'Rodi Workshop',
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
    continueScan: (p) => `Resume inspection (${p})`,
    entryLabel: 'Check-in',
    exitLabel: 'Exit 360°',
    tiresProgress: (n) => `${n}/4 tyres`,
    damagesCount: (n) => `${n} damages`,
    open: 'Resume',
    scanCar: 'Scan vehicle',
    scanCarSub: 'Plate · 4 tyres · AI 360° walkaround',
    workshopCars: 'Cars in workshop',
    noCars: 'No active vehicles in the workshop right now.',
    offline: 'Could not load workshop vehicles',
    tiresToChange: (n) => `${n} to replace`,
    exit360: 'Exit 360°',
    redoExit360: 'Redo Exit 360°',
    status: {
      registered: 'Registered',
      in_progress: 'In progress',
      ready: 'Ready',
      delivered: 'Delivered',
      rejected: 'Declined',
    },
  },
  fr: {
    role: 'Atelier Rodi',
    morning: 'Bonjour',
    afternoon: 'Bon après-midi',
    evening: 'Bonsoir',
    continueScan: (p) => `Reprendre la révision (${p})`,
    entryLabel: 'Réception',
    exitLabel: 'Sortie 360°',
    tiresProgress: (n) => `${n}/4 pneus`,
    damagesCount: (n) => `${n} dommages`,
    open: 'Continuer',
    scanCar: 'Scanner voiture',
    scanCarSub: 'Plaque · 4 pneus · Vidéo 360° IA',
    workshopCars: 'Voitures à l’atelier',
    noCars: 'Aucun véhicule actif dans l’atelier.',
    offline: 'Impossible de charger les véhicules',
    tiresToChange: (n) => `${n} à changer`,
    exit360: 'Sortie 360°',
    redoExit360: 'Refaire Sortie 360°',
    status: {
      registered: 'Enregistré',
      in_progress: 'En cours',
      ready: 'Prêt',
      delivered: 'Livré',
      rejected: 'Refusé',
    },
  },
  pt: {
    role: 'Oficina Rodi',
    morning: 'Bom dia',
    afternoon: 'Boa tarde',
    evening: 'Boa noite',
    continueScan: (p) => `Continuar revisão (${p})`,
    entryLabel: 'Receção',
    exitLabel: 'Saída 360°',
    tiresProgress: (n) => `${n}/4 pneus`,
    damagesCount: (n) => `${n} danos`,
    open: 'Continuar',
    scanCar: 'Digitalizar carro',
    scanCarSub: 'Matrícula · 4 pneus · Vídeo 360° IA',
    workshopCars: 'Carros na oficina',
    noCars: 'Não há veículos ativos na oficina de momento.',
    offline: 'Não foi possível carregar a oficina',
    tiresToChange: (n) => `${n} para trocar`,
    exit360: 'Saída 360°',
    redoExit360: 'Repetir Saída 360°',
    status: {
      registered: 'Registado',
      in_progress: 'Em oficina',
      ready: 'Pronto',
      delivered: 'Entregue',
      rejected: 'Rejeitado',
    },
  },
}

function statusColors(status: CarStatus): { bg: string; fg: string } {
  switch (status) {
    case 'ready':
    case 'delivered':
      return { bg: COLORS.okBg, fg: COLORS.okFg }
    case 'in_progress':
      return { bg: COLORS.warnBg, fg: COLORS.warnFg }
    case 'rejected':
      return { bg: COLORS.dangerBg, fg: COLORS.dangerFg }
    case 'registered':
    default:
      return { bg: COLORS.infoBg, fg: COLORS.infoFg }
  }
}

function formatEntryDate(iso: string, lang: Lang): string {
  try {
    const d = new Date(iso)
    return d.toLocaleDateString(lang, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

export default function HomeScreen() {
  const scan = useScan()
  const { draft, settings, reset, navigate } = scan
  const lang: Lang = (scan as { lang?: Lang }).lang ?? draft.language ?? 'es'
  const c = COPY[lang] ?? COPY.es

  const [cars, setCars] = useState<ActiveCar[] | null>(null)
  const [carsError, setCarsError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [updatingEntryId, setUpdatingEntryId] = useState<string | null>(null)

  const loadCars = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true)
    setCarsError(null)
    try {
      const list = await api.activeCars()
      setCars(list)
    } catch (e) {
      setCarsError((e as Error).message || 'Error')
    } finally {
      if (isPull) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadCars(false)
  }, [loadCars])

  const scannedWheelsCount = POSITIONS.filter(
    (p) => sidewallDone(draft.tires[p]) || groovesDone(draft.tires[p]) || tireDone(draft.tires[p]),
  ).length
  const hasActiveDraft =
    draft.plate.trim().length > 0 ||
    scannedWheelsCount > 0 ||
    draft.damages.length > 0 ||
    Boolean(draft.videoUrl)

  const hour = new Date().getHours()
  const greeting = hour < 14 ? c.morning : hour < 21 ? c.afternoon : c.evening
  const mechanicName = (settings as { mechanic?: string } | undefined)?.mechanic?.trim() ?? ''
  const todayLabel = new Date().toLocaleDateString(lang, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })

  function handleStartNewScan() {
    ;(haptic as (t?: string) => void)('light')
    reset()
    navigate({ name: 'plate' })
  }

  function handleResumeDraft() {
    ;(haptic as (t?: string) => void)('light')
    if (draft.kind === 'exit') {
      navigate({ name: 'video' })
    } else if (draft.plate.trim().length > 0 || scannedWheelsCount > 0) {
      navigate({ name: 'tires' })
    } else {
      navigate({ name: 'plate' })
    }
  }

  function handleStartExit(car: ActiveCar) {
    ;(haptic as (t?: string) => void)('light')
    const s = scan as unknown as {
      startExit?: (active: ActiveCar) => void
      update?: (patch: Partial<ScanDraft>) => void
      updateDraft?: (patch: Partial<ScanDraft>) => void
      setDraft?: (fn: (prev: ScanDraft) => ScanDraft) => void
    }
    if (typeof s.startExit === 'function') {
      s.startExit(car)
      navigate({ name: 'video' })
      return
    }
    reset()
    const patch: Partial<ScanDraft> = {
      kind: 'exit',
      entryId: car.entry_id,
      plate: car.plate,
      brand: car.brand ?? '',
      model: car.model ?? '',
      clientName: car.client_name ?? '',
      startedAt: Date.now(),
    }
    if (typeof s.update === 'function') s.update(patch)
    else if (typeof s.updateDraft === 'function') s.updateDraft(patch)
    else if (typeof s.setDraft === 'function') s.setDraft((prev) => ({ ...prev, ...patch }))
    navigate({ name: 'video' })
  }

  async function handleSetCarStatus(car: ActiveCar, nextStatus: CarStatus) {
    if (updatingEntryId === car.entry_id || car.status === nextStatus) return
    setUpdatingEntryId(car.entry_id)
    setCarsError(null)
    // Optimistic UI update
    const prevStatus = car.status
    setCars((prev) =>
      prev ? prev.map((item) => (item.entry_id === car.entry_id ? { ...item, status: nextStatus } : item)) : prev,
    )
    try {
      const apiCalls = api as unknown as {
        setCarStatus?: (entryId: string, st: CarStatus) => Promise<unknown>
        setStatus?: (entryId: string, st: CarStatus) => Promise<unknown>
      }
      if (typeof apiCalls.setCarStatus === 'function') {
        await apiCalls.setCarStatus(car.entry_id, nextStatus)
      } else if (typeof apiCalls.setStatus === 'function') {
        await apiCalls.setStatus(car.entry_id, nextStatus)
      }
      ;(haptic as (t?: string) => void)('success')
    } catch (e) {
      setCars((prev) =>
        prev ? prev.map((item) => (item.entry_id === car.entry_id ? { ...item, status: prevStatus } : item)) : prev,
      )
      ;(haptic as (t?: string) => void)('error')
      setCarsError((e as Error).message || 'Error')
    } finally {
      setUpdatingEntryId(null)
    }
  }

  function handleCycleStatus(car: ActiveCar) {
    const idx = CYCLE_STATUSES.indexOf(car.status)
    const next = CYCLE_STATUSES[(idx + 1) % CYCLE_STATUSES.length]
    void handleSetCarStatus(car, next)
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void loadCars(true)}
          tintColor={COLORS.dark}
        />
      }
    >
      {/* Hero Banner */}
      <View style={styles.heroCard}>
        <Text style={styles.heroSub}>
          {c.role} · {todayLabel}
        </Text>
        <Text style={styles.heroTitle}>
          {greeting}
          {mechanicName ? `, ${mechanicName}` : ''}
        </Text>
      </View>

      {/* Active Draft Resume Card */}
      {hasActiveDraft && (
        <Pressable
          onPress={handleResumeDraft}
          style={({ pressed }) => [styles.resumeCard, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <View style={styles.resumeIconWrap}>
            <Ionicons name="play-circle" size={26} color={COLORS.dark} />
          </View>
          <View style={styles.resumeBody}>
            <Text style={styles.resumeTitle} numberOfLines={1}>
              {c.continueScan(draft.plate.trim() || '...')}
            </Text>
            <Text style={styles.resumeMeta} numberOfLines={1}>
              {[
                draft.kind === 'exit' ? c.exitLabel : c.entryLabel,
                c.tiresProgress(scannedWheelsCount),
                draft.damages.length > 0 ? c.damagesCount(draft.damages.length) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
          <View style={styles.resumeBadge}>
            <Text style={styles.resumeBadgeText}>{c.open}</Text>
            <Ionicons name="chevron-forward" size={14} color={COLORS.yellow} />
          </View>
        </Pressable>
      )}

      {/* Primary Scan CTA */}
      <Pressable
        onPress={handleStartNewScan}
        style={({ pressed }) => [styles.scanCta, pressed && styles.scanCtaPressed]}
        accessibilityRole="button"
      >
        <View style={styles.scanCtaIconBox}>
          <Ionicons name="camera" size={28} color={COLORS.yellow} />
        </View>
        <View style={styles.scanCtaTextWrap}>
          <Text style={styles.scanCtaTitle}>{c.scanCar}</Text>
          <Text style={styles.scanCtaSub}>{c.scanCarSub}</Text>
        </View>
        <Ionicons name="arrow-forward-circle" size={28} color={COLORS.dark} />
      </Pressable>

      {/* Active Cars in Workshop */}
      <View style={styles.sectionHeader}>
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>{c.workshopCars}</Text>
          {cars && cars.length > 0 && (
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>{cars.length}</Text>
            </View>
          )}
        </View>
        <Pressable
          onPress={() => void loadCars(true)}
          hitSlop={10}
          style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="refresh" size={19} color={COLORS.dark} />
        </Pressable>
      </View>

      {cars === null && !carsError && (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={COLORS.dark} />
        </View>
      )}

      {carsError && (
        <View style={styles.warnBox}>
          <Ionicons name="warning-outline" size={18} color={COLORS.warnFg} />
          <Text style={styles.warnText}>
            {c.offline} ({carsError})
          </Text>
        </View>
      )}

      {cars && cars.length === 0 && (
        <View style={styles.emptyCard}>
          <Ionicons name="car-sport-outline" size={28} color={COLORS.muted} />
          <Text style={styles.emptyText}>{c.noCars}</Text>
        </View>
      )}

      {cars &&
        cars.length > 0 &&
        cars.map((car) => {
          const pillColors = statusColors(car.status)
          const busy = updatingEntryId === car.entry_id
          const vehicleLabel = [car.brand, car.model].filter(Boolean).join(' ') || car.plate

          return (
            <View key={car.entry_id} style={styles.carCard}>
              <View style={styles.carTopRow}>
                <View style={styles.plateChip}>
                  <Text style={styles.plateChipText}>{car.plate}</Text>
                </View>

                <View style={styles.carInfo}>
                  <Text style={styles.carModelText} numberOfLines={1}>
                    {vehicleLabel}
                  </Text>
                  <Text style={styles.carMetaText} numberOfLines={1}>
                    {[
                      car.client_name,
                      formatEntryDate(car.entry_at, lang),
                      car.tires_replace > 0 ? c.tiresToChange(car.tires_replace) : null,
                      car.damages > 0 ? c.damagesCount(car.damages) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </View>

                {/* 1-tap cycle status pill */}
                <Pressable
                  onPress={() => handleCycleStatus(car)}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.statusPill,
                    { backgroundColor: pillColors.bg },
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={pillColors.fg} />
                  ) : (
                    <>
                      <Text style={[styles.statusPillText, { color: pillColors.fg }]}>
                        {c.status[car.status] ?? car.status}
                      </Text>
                      <Ionicons name="sync" size={12} color={pillColors.fg} />
                    </>
                  )}
                </Pressable>
              </View>

              {/* Direct 1-tap status segmented bar */}
              <View style={styles.statusSegmented}>
                {CYCLE_STATUSES.map((st) => {
                  const active = car.status === st
                  return (
                    <Pressable
                      key={st}
                      disabled={busy}
                      onPress={() => void handleSetCarStatus(car, st)}
                      style={[styles.segmentBtn, active && styles.segmentBtnActive]}
                    >
                      <Text style={[styles.segmentBtnText, active && styles.segmentBtnTextActive]}>
                        {c.status[st]}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>

              {/* Direct Salida 360° CTA */}
              <Pressable
                onPress={() => handleStartExit(car)}
                style={({ pressed }) => [styles.exitBtn, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Ionicons name="videocam" size={18} color={COLORS.dark} />
                <Text style={styles.exitBtnText}>
                  {car.exit_id ? c.redoExit360 : c.exit360}
                </Text>
                <Ionicons name="arrow-forward" size={16} color={COLORS.dark} />
              </Pressable>
            </View>
          )
        })}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  heroCard: {
    backgroundColor: COLORS.dark,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 4,
  },
  heroSub: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  resumeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.dark,
    padding: 14,
    gap: 12,
  },
  resumeIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeBody: {
    flex: 1,
    gap: 2,
  },
  resumeTitle: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  resumeMeta: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  resumeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.dark,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  resumeBadgeText: {
    color: COLORS.yellow,
    fontSize: 12,
    fontWeight: '800',
  },
  scanCta: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.yellow,
    borderRadius: 18,
    padding: 18,
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  scanCtaPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },
  scanCtaIconBox: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: COLORS.dark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanCtaTextWrap: {
    flex: 1,
    gap: 2,
  },
  scanCtaTitle: {
    color: COLORS.dark,
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  scanCtaSub: {
    color: COLORS.dark,
    opacity: 0.82,
    fontSize: 13,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    color: COLORS.dark,
    fontSize: 17,
    fontWeight: '800',
  },
  countBadge: {
    backgroundColor: COLORS.dark,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  countBadgeText: {
    color: COLORS.yellow,
    fontSize: 12,
    fontWeight: '800',
  },
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.warnBg,
    borderRadius: 12,
    padding: 12,
  },
  warnText: {
    flex: 1,
    color: COLORS.warnFg,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    color: COLORS.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  carCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 11,
  },
  carTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  plateChip: {
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: '#FAFAFA',
  },
  plateChipText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.8,
    fontVariant: ['tabular-nums'],
  },
  carInfo: {
    flex: 1,
    gap: 2,
  },
  carModelText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '700',
  },
  carMetaText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '800',
  },
  statusSegmented: {
    flexDirection: 'row',
    backgroundColor: '#ECECEE',
    borderRadius: 10,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: COLORS.dark,
  },
  segmentBtnText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '700',
  },
  segmentBtnTextActive: {
    color: '#FFFFFF',
  },
  exitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.yellow,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  exitBtnText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
  },
})
