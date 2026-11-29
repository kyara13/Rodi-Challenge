import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, depthStatus, formatEur, formatMm } from '../theme'
import type {
  CarStatus,
  Inspection,
  InspectionRow,
  Lang,
  Sidewall,
  TirePosition,
} from '../types'
import { api, mediaUrl } from '../api'
import { haptic } from '../voice'
import { useScan } from '../store'

const COPY: Record<
  Lang,
  {
    title: string
    searchPlaceholder: string
    empty: string
    errorLoad: string
    entry: string
    exit: string
    tiresToChange: (n: number) => string
    damagesCount: (n: number) => string
    emailSent: string
    vehicleSection: string
    tiresSection: string
    damagesSection: string
    noDamages: string
    quoteSection: string
    noQuote: string
    totalLabel: string
    notesLabel: string
    treadNotMeasured: string
    wheelNames: Record<TirePosition, string>
    severity: Record<'low' | 'medium' | 'high', string>
    status: Record<CarStatus, string>
  }
> = {
  es: {
    title: 'Historial',
    searchPlaceholder: 'Buscar por matrícula, marca o cliente...',
    empty: 'No se encontraron revisiones registradas.',
    errorLoad: 'No se pudo cargar el historial',
    entry: 'Entrada',
    exit: 'Salida 360°',
    tiresToChange: (n) => `${n} neum. a cambiar`,
    damagesCount: (n) => `${n} daño${n === 1 ? '' : 's'}`,
    emailSent: 'Enviado',
    vehicleSection: 'Vehículo y visita',
    tiresSection: 'Neumáticos (Int / Ext)',
    damagesSection: 'Daños carrocería 360°',
    noDamages: 'Sin daños exteriores registrados.',
    quoteSection: 'Presupuesto',
    noQuote: 'Sin líneas de presupuesto.',
    totalLabel: 'Total presupuesto',
    notesLabel: 'Notas del mecánico',
    treadNotMeasured: 'Dibujo no medido',
    wheelNames: {
      FL: 'Del. izq.',
      FR: 'Del. der.',
      RL: 'Tras. izq.',
      RR: 'Tras. der.',
    },
    severity: {
      low: 'Leve',
      medium: 'Medio',
      high: 'Alto',
    },
    status: {
      registered: 'Registrado',
      in_progress: 'En taller',
      ready: 'Listo',
      delivered: 'Entregado',
      rejected: 'Rechazado',
    },
  },
  ca: {
    title: 'Historial',
    searchPlaceholder: 'Cercar per matrícula, marca o client...',
    empty: 'No s’han trobat revisions registrades.',
    errorLoad: 'No s’ha pogut carregar l’historial',
    entry: 'Entrada',
    exit: 'Sortida 360°',
    tiresToChange: (n) => `${n} pneum. per canviar`,
    damagesCount: (n) => `${n} dany${n === 1 ? '' : 's'}`,
    emailSent: 'Enviat',
    vehicleSection: 'Vehicle i visita',
    tiresSection: 'Pneumàtics (Int / Ext)',
    damagesSection: 'Danys carrosseria 360°',
    noDamages: 'Sense danys exteriors registrats.',
    quoteSection: 'Pressupost',
    noQuote: 'Sense línies de pressupost.',
    totalLabel: 'Total pressupost',
    notesLabel: 'Notes del mecànic',
    treadNotMeasured: 'Dibuix no mesurat',
    wheelNames: {
      FL: 'Dav. esq.',
      FR: 'Dav. dreta',
      RL: 'Tras. esq.',
      RR: 'Tras. dreta',
    },
    severity: {
      low: 'Lleu',
      medium: 'Mitjà',
      high: 'Alt',
    },
    status: {
      registered: 'Registrat',
      in_progress: 'Al taller',
      ready: 'Llest',
      delivered: 'Lliurat',
      rejected: 'Rebutjat',
    },
  },
  en: {
    title: 'History',
    searchPlaceholder: 'Search by plate, make or customer...',
    empty: 'No inspections found.',
    errorLoad: 'Could not load history',
    entry: 'Check-in',
    exit: 'Exit 360°',
    tiresToChange: (n) => `${n} tyre(s) to replace`,
    damagesCount: (n) => `${n} damage${n === 1 ? '' : 's'}`,
    emailSent: 'Sent',
    vehicleSection: 'Vehicle & visit',
    tiresSection: 'Tyres (Inner / Outer)',
    damagesSection: '360° Bodywork Damages',
    noDamages: 'No exterior damages logged.',
    quoteSection: 'Quote',
    noQuote: 'No quote items.',
    totalLabel: 'Quote Total',
    notesLabel: 'Mechanic notes',
    treadNotMeasured: 'Tread not measured',
    wheelNames: {
      FL: 'Front L',
      FR: 'Front R',
      RL: 'Rear L',
      RR: 'Rear R',
    },
    severity: {
      low: 'Low',
      medium: 'Medium',
      high: 'High',
    },
    status: {
      registered: 'Registered',
      in_progress: 'In progress',
      ready: 'Ready',
      delivered: 'Delivered',
      rejected: 'Declined',
    },
  },
  fr: {
    title: 'Historique',
    searchPlaceholder: 'Rechercher par plaque, marque ou client...',
    empty: 'Aucune révision trouvée.',
    errorLoad: 'Impossible de charger l’historique',
    entry: 'Entrée',
    exit: 'Sortie 360°',
    tiresToChange: (n) => `${n} pneu(s) à changer`,
    damagesCount: (n) => `${n} dommage${n === 1 ? '' : 's'}`,
    emailSent: 'Envoyé',
    vehicleSection: 'Véhicule et visite',
    tiresSection: 'Pneus (Int / Ext)',
    damagesSection: 'Dommages carrosserie 360°',
    noDamages: 'Aucun dommage extérieur relevé.',
    quoteSection: 'Devis',
    noQuote: 'Aucune ligne de devis.',
    totalLabel: 'Total devis',
    notesLabel: 'Notes du mécanicien',
    treadNotMeasured: 'Sculpture non mesurée',
    wheelNames: {
      FL: 'Av. G',
      FR: 'Av. D',
      RL: 'Arr. G',
      RR: 'Arr. D',
    },
    severity: {
      low: 'Faible',
      medium: 'Moyen',
      high: 'Élevé',
    },
    status: {
      registered: 'Enregistré',
      in_progress: 'En cours',
      ready: 'Prêt',
      delivered: 'Livré',
      rejected: 'Refusé',
    },
  },
  pt: {
    title: 'Histórico',
    searchPlaceholder: 'Pesquisar por matrícula, marca ou cliente...',
    empty: 'Nenhuma revisão encontrada.',
    errorLoad: 'Não foi possível carregar o histórico',
    entry: 'Entrada',
    exit: 'Saída 360°',
    tiresToChange: (n) => `${n} pneu(s) para trocar`,
    damagesCount: (n) => `${n} dano${n === 1 ? '' : 's'}`,
    emailSent: 'Enviado',
    vehicleSection: 'Veículo e visita',
    tiresSection: 'Pneus (Int / Ext)',
    damagesSection: 'Danos carroçaria 360°',
    noDamages: 'Sem danos exteriores registados.',
    quoteSection: 'Orçamento',
    noQuote: 'Sem linhas de orçamento.',
    totalLabel: 'Total do orçamento',
    notesLabel: 'Notas do mecânico',
    treadNotMeasured: 'Piso não medido',
    wheelNames: {
      FL: 'Diant. esq.',
      FR: 'Diant. dir.',
      RL: 'Tras. esq.',
      RR: 'Tras. dir.',
    },
    severity: {
      low: 'Leve',
      medium: 'Médio',
      high: 'Alto',
    },
    status: {
      registered: 'Registado',
      in_progress: 'Em oficina',
      ready: 'Pronto',
      delivered: 'Entregue',
      rejected: 'Rejeitado',
    },
  },
}

function formatVisitDate(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(lang, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function formatClock(sec: number | null | undefined): string | null {
  if (!sec || sec <= 0) return null
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min`
}

function formatSidewallSpec(sw: Sidewall | null | undefined): string | null {
  if (!sw) return null
  const size = sw.width_mm
    ? `${sw.width_mm}/${sw.aspect_ratio ?? '?'} R${sw.rim_inches ?? '?'}${
        sw.load_index ? ` ${sw.load_index}${sw.speed_rating ?? ''}` : ''
      }`
    : null
  const dot =
    sw.dot?.week && sw.dot?.year
      ? `DOT ${String(sw.dot.week).padStart(2, '0')}/${sw.dot.year}`
      : sw.dot?.year
        ? `DOT ${sw.dot.year}`
        : null
  const parts = [size, sw.brand ?? null, dot].filter(Boolean) as string[]
  return parts.length > 0 ? parts.join(' · ') : sw.raw_text ?? null
}

function statusPillColors(st: CarStatus | null | undefined): { bg: string; fg: string } {
  switch (st) {
    case 'ready':
    case 'delivered':
      return { bg: COLORS.okBg, fg: COLORS.okFg }
    case 'in_progress':
      return { bg: COLORS.warnBg, fg: COLORS.warnFg }
    case 'rejected':
      return { bg: COLORS.dangerBg, fg: COLORS.dangerFg }
    default:
      return { bg: COLORS.infoBg, fg: COLORS.infoFg }
  }
}

export default function HistoryScreen() {
  const scan = useScan()
  const lang: Lang = (scan as { lang?: Lang }).lang ?? scan.draft.language ?? 'es'
  const c = COPY[lang] ?? COPY.es

  const [rows, setRows] = useState<InspectionRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')

  const [selectedRow, setSelectedRow] = useState<InspectionRow | null>(null)
  const [detail, setDetail] = useState<Inspection | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const loadHistory = useCallback(async (isPull = false) => {
    if (isPull) setRefreshing(true)
    setError(null)
    try {
      const list = await api.listInspections()
      setRows(list)
    } catch (e) {
      setError((e as Error).message || 'Error')
    } finally {
      if (isPull) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadHistory(false)
  }, [loadHistory])

  const filteredRows = useMemo(() => {
    if (!rows) return []
    const qClean = query.replace(/[\s-]/g, '').toUpperCase()
    const qRaw = query.trim().toUpperCase()
    if (!qClean) return rows
    return rows.filter((r) => {
      const plateClean = r.plate.replace(/[\s-]/g, '').toUpperCase()
      const meta = `${r.brand ?? ''} ${r.model ?? ''} ${r.client_name ?? ''}`.toUpperCase()
      return plateClean.includes(qClean) || meta.includes(qRaw)
    })
  }, [rows, query])

  async function openDetail(row: InspectionRow) {
    ;(haptic as (t?: string) => void)('light')
    setSelectedRow(row)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      const ins = await api.getInspection(row.id)
      setDetail(ins)
    } catch (e) {
      setDetailError((e as Error).message || 'Error')
    } finally {
      setDetailLoading(false)
    }
  }

  function closeModal() {
    setSelectedRow(null)
    setDetail(null)
    setDetailError(null)
  }

  return (
    <View style={styles.screen}>
      {/* Top Title & Search Filter */}
      <View style={styles.topArea}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>{c.title}</Text>
          <Pressable
            onPress={() => void loadHistory(true)}
            hitSlop={10}
            style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
          >
            <Ionicons name="refresh" size={19} color={COLORS.dark} />
          </Pressable>
        </View>

        <View style={styles.searchBar}>
          <Ionicons name="search" size={18} color={COLORS.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={c.searchPlaceholder}
            placeholderTextColor={COLORS.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            style={styles.searchInput}
          />
          {query.length > 0 && (
            <Pressable onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={COLORS.muted} />
            </Pressable>
          )}
        </View>
      </View>

      {rows === null && !error && (
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={COLORS.dark} />
        </View>
      )}

      {error && (
        <View style={styles.errorBox}>
          <Ionicons name="alert-circle" size={18} color={COLORS.dangerFg} />
          <Text style={styles.errorText}>
            {c.errorLoad} ({error})
          </Text>
        </View>
      )}

      <FlatList
        data={filteredRows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void loadHistory(true)}
            tintColor={COLORS.dark}
          />
        }
        ListEmptyComponent={
          rows !== null ? (
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={28} color={COLORS.muted} />
              <Text style={styles.emptyText}>{c.empty}</Text>
            </View>
          ) : undefined
        }
        renderItem={({ item }) => {
          const isEntry = item.kind === 'entry'
          const stColors = statusPillColors(item.status)
          const vehicleName = [item.brand, item.model].filter(Boolean).join(' ') || item.plate
          const dur = formatClock(item.duration_seconds)

          return (
            <Pressable
              onPress={() => void openDetail(item)}
              style={({ pressed }) => [styles.rowCard, pressed && styles.pressed]}
            >
              <View
                style={[
                  styles.kindCircle,
                  { backgroundColor: isEntry ? COLORS.infoBg : COLORS.okBg },
                ]}
              >
                <Ionicons
                  name={isEntry ? 'log-in-outline' : 'log-out-outline'}
                  size={18}
                  color={isEntry ? COLORS.infoFg : COLORS.okFg}
                />
              </View>

              <View style={styles.rowMain}>
                <View style={styles.rowTopLine}>
                  <View style={styles.plateChip}>
                    <Text style={styles.plateChipText}>{item.plate}</Text>
                  </View>
                  <Text style={styles.rowVehicle} numberOfLines={1}>
                    {vehicleName}
                  </Text>
                  {item.status && (
                    <View style={[styles.statusBadge, { backgroundColor: stColors.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: stColors.fg }]}>
                        {c.status[item.status] ?? item.status}
                      </Text>
                    </View>
                  )}
                </View>

                <Text style={styles.rowDateText}>
                  {isEntry ? c.entry : c.exit} · {formatVisitDate(item.created_at, lang)}
                </Text>

                <Text style={styles.rowMetricsText} numberOfLines={1}>
                  {[
                    isEntry && item.tires_replace > 0 ? c.tiresToChange(item.tires_replace) : null,
                    c.damagesCount(item.damages),
                    isEntry && item.total_eur > 0 ? formatEur(item.total_eur) : null,
                    item.mechanic,
                    dur,
                    item.report_sent ? `✓ ${c.emailSent}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
            </Pressable>
          )
        }}
      />

      {/* Detail Modal */}
      <Modal
        visible={selectedRow !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeModal}
      >
        <View style={styles.modalRoot}>
          {/* Modal Header */}
          <View style={styles.modalHeader}>
            <View style={styles.modalHeaderLeft}>
              <View style={styles.modalPlateChip}>
                <Text style={styles.modalPlateText}>{selectedRow?.plate}</Text>
              </View>
              <Text style={styles.modalHeaderTitle} numberOfLines={1}>
                {selectedRow?.kind === 'exit' ? c.exit : c.entry}
              </Text>
            </View>
            <Pressable onPress={closeModal} hitSlop={10} style={styles.modalCloseBtn}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.modalContent}>
            {detailLoading && (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={COLORS.dark} />
              </View>
            )}

            {detailError && (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={COLORS.dangerFg} />
                <Text style={styles.errorText}>{detailError}</Text>
              </View>
            )}

            {detail && (
              <>
                {/* Vehicle & Metadata Card */}
                <View style={styles.modalCard}>
                  <Text style={styles.sectionUpper}>{c.vehicleSection}</Text>
                  <Text style={styles.detailVehicleTitle}>
                    {[detail.vehicle?.brand, detail.vehicle?.model].filter(Boolean).join(' ') ||
                      detail.plate}
                  </Text>
                  <Text style={styles.detailMeta}>
                    {[
                      formatVisitDate(detail.created_at ?? selectedRow?.created_at, lang),
                      detail.vehicle?.color,
                      detail.vehicle?.mileage_km
                        ? `${detail.vehicle.mileage_km.toLocaleString('es-ES')} km`
                        : null,
                      detail.mechanic ? `Mec.: ${detail.mechanic}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  {(detail.client_name || detail.client_phone) && (
                    <Text style={styles.detailMeta}>
                      {[detail.client_name, detail.client_phone].filter(Boolean).join(' · ')}
                    </Text>
                  )}
                  {detail.mechanic_notes ? (
                    <View style={styles.noteBox}>
                      <Text style={styles.noteLabel}>{c.notesLabel}:</Text>
                      <Text style={styles.noteText}>{detail.mechanic_notes}</Text>
                    </View>
                  ) : null}
                </View>

                {/* Tires Section */}
                {detail.tires && detail.tires.length > 0 && (
                  <View style={styles.modalCard}>
                    <Text style={styles.sectionUpper}>{c.tiresSection}</Text>
                    {detail.tires.map((tr, i) => {
                      const spec = formatSidewallSpec(tr.sidewall)
                      const inner = tr.tread?.depth_mm?.inner ?? null
                      const outer = tr.tread?.depth_mm?.outer ?? null
                      const min =
                        tr.tread?.min_depth_mm ??
                        (inner !== null || outer !== null
                          ? Math.min(
                              ...[inner, outer].filter((x): x is number => typeof x === 'number'),
                            )
                          : null)
                      const ds = depthStatus(min)
                      const badgeBg =
                        ds === 'illegal'
                          ? COLORS.dangerBg
                          : tr.status === 'replace' || ds === 'replace'
                            ? COLORS.replaceBg
                            : tr.status === 'watch' || ds === 'watch'
                              ? COLORS.warnBg
                              : COLORS.okBg
                      const badgeFg =
                        ds === 'illegal'
                          ? COLORS.dangerFg
                          : tr.status === 'replace' || ds === 'replace'
                            ? COLORS.replaceFg
                            : tr.status === 'watch' || ds === 'watch'
                              ? COLORS.warnFg
                              : COLORS.okFg

                      return (
                        <View
                          key={tr.position}
                          style={[
                            styles.detailTireRow,
                            i < detail.tires.length - 1 && styles.divider,
                          ]}
                        >
                          <View style={styles.detailTireTop}>
                            <Text style={styles.detailTireName}>{c.wheelNames[tr.position]}</Text>
                            <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                              <Text style={[styles.statusBadgeText, { color: badgeFg }]}>
                                {min !== null ? `${formatMm(min)} mm` : tr.status.toUpperCase()}
                              </Text>
                            </View>
                          </View>
                          {spec && <Text style={styles.detailSpecText}>{spec}</Text>}
                          <Text style={styles.detailDepthText}>
                            {inner !== null || outer !== null
                              ? `Int ${formatMm(inner)} mm · Ext ${formatMm(outer)} mm`
                              : c.treadNotMeasured}
                          </Text>
                        </View>
                      )
                    })}
                  </View>
                )}

                {/* Damages Section with Frame Thumbnails */}
                <View style={styles.modalCard}>
                  <Text style={styles.sectionUpper}>
                    {c.damagesSection} ({detail.damages?.length ?? 0})
                  </Text>
                  {!detail.damages || detail.damages.length === 0 ? (
                    <Text style={styles.detailMeta}>{c.noDamages}</Text>
                  ) : (
                    detail.damages.map((d, i) => {
                      const rawFrame = d.frame ? mediaUrl(d.frame) : null
                      const frameUri = typeof rawFrame === 'string' && rawFrame.length > 0 ? rawFrame : null
                      const sevBg =
                        d.severity === 'high'
                          ? COLORS.dangerBg
                          : d.severity === 'medium'
                            ? COLORS.warnBg
                            : COLORS.infoBg
                      const sevFg =
                        d.severity === 'high'
                          ? COLORS.dangerFg
                          : d.severity === 'medium'
                            ? COLORS.warnFg
                            : COLORS.infoFg

                      return (
                        <View
                          key={`${d.number}-${i}`}
                          style={[
                            styles.damageRow,
                            i < detail.damages.length - 1 && styles.divider,
                          ]}
                        >
                          {frameUri ? (
                            <Image
                              source={{ uri: frameUri }}
                              style={styles.damageThumb}
                              resizeMode="cover"
                            />
                          ) : (
                            <View style={styles.damageThumbPlaceholder}>
                              <Ionicons name="car-outline" size={22} color={COLORS.muted} />
                            </View>
                          )}

                          <View style={styles.damageBody}>
                            <View style={styles.damageTopLine}>
                              <Text style={styles.damageZoneText}>
                                #{d.number} · {d.zone}
                              </Text>
                              <View style={[styles.statusBadge, { backgroundColor: sevBg }]}>
                                <Text style={[styles.statusBadgeText, { color: sevFg }]}>
                                  {c.severity[d.severity] ?? d.severity}
                                </Text>
                              </View>
                            </View>
                            <Text style={styles.damageTypeText}>{d.damage_type}</Text>
                            {d.description ? (
                              <Text style={styles.damageDescText}>{d.description}</Text>
                            ) : null}
                          </View>
                        </View>
                      )
                    })
                  )}
                </View>

                {/* Quote Total Card */}
                {detail.kind === 'entry' && (
                  <View style={styles.modalCard}>
                    <Text style={styles.sectionUpper}>{c.quoteSection}</Text>
                    {!detail.quote || detail.quote.length === 0 ? (
                      <Text style={styles.detailMeta}>{c.noQuote}</Text>
                    ) : (
                      <>
                        {detail.quote.map((q) => (
                          <View key={q.price_code} style={styles.quoteRow}>
                            <Text style={styles.quoteLabelText}>
                              {q.quantity} × {q.label ?? q.price_code}
                            </Text>
                            <Text style={styles.quotePriceText}>
                              {formatEur(q.unit_price_eur * q.quantity)}
                            </Text>
                          </View>
                        ))}
                      </>
                    )}
                    <View style={styles.totalRow}>
                      <Text style={styles.totalLabelText}>{c.totalLabel}</Text>
                      <Text style={styles.totalValueText}>
                        {formatEur(detail.total_eur ?? selectedRow?.total_eur ?? 0)}
                      </Text>
                    </View>
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topArea: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 10,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    color: COLORS.dark,
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.3,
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
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    backgroundColor: COLORS.card,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: COLORS.dark,
    paddingVertical: 0,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 10,
  },
  centerBox: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    color: COLORS.dangerFg,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  emptyText: {
    color: COLORS.muted,
    fontSize: 14,
    textAlign: 'center',
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
  },
  kindCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMain: {
    flex: 1,
    gap: 3,
  },
  rowTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  plateChip: {
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    backgroundColor: '#FAFAFA',
  },
  plateChipText: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.7,
  },
  rowVehicle: {
    flex: 1,
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  rowDateText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '600',
  },
  rowMetricsText: {
    color: COLORS.muted,
    fontSize: 12,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  modalRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.dark,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  modalPlateChip: {
    backgroundColor: COLORS.yellow,
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  modalPlateText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.9,
  },
  modalHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalContent: {
    padding: 16,
    paddingBottom: 40,
    gap: 12,
  },
  modalCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
    gap: 8,
  },
  sectionUpper: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  detailVehicleTitle: {
    color: COLORS.dark,
    fontSize: 18,
    fontWeight: '900',
  },
  detailMeta: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  noteBox: {
    backgroundColor: '#F6F6F3',
    borderRadius: 10,
    padding: 10,
    gap: 2,
    marginTop: 4,
  },
  noteLabel: {
    color: COLORS.dark,
    fontSize: 12,
    fontWeight: '800',
  },
  noteText: {
    color: COLORS.dark,
    fontSize: 13,
  },
  detailTireRow: {
    paddingVertical: 8,
    gap: 3,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEA',
  },
  detailTireTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  detailTireName: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  detailSpecText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  detailDepthText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  damageRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
  },
  damageThumb: {
    width: 78,
    height: 58,
    borderRadius: 10,
    backgroundColor: '#E5E5E2',
  },
  damageThumbPlaceholder: {
    width: 78,
    height: 58,
    borderRadius: 10,
    backgroundColor: '#EFEFEC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  damageBody: {
    flex: 1,
    gap: 2,
  },
  damageTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  damageZoneText: {
    flex: 1,
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  damageTypeText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  damageDescText: {
    color: COLORS.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  quoteRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 4,
  },
  quoteLabelText: {
    flex: 1,
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  quotePriceText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#EDEDEA',
    paddingTop: 10,
    marginTop: 4,
  },
  totalLabelText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  totalValueText: {
    color: COLORS.dark,
    fontSize: 20,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.78,
  },
})
