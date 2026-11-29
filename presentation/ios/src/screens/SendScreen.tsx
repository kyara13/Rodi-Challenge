import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, formatEur } from '../theme'
import type { Inspection, Lang, QuoteLine, ScanDraft, ScreenRoute } from '../types'
import { api } from '../api'
import { haptic, say } from '../voice'
import { toInspection, useScan } from '../store'
import ScanHeaderNative from '../components/ScanHeaderNative'

interface SendStatusInfo {
  database?: string
  email?: string
  webhook?: string
  subject?: string
  new_damages?: string[]
  whatsapp_url?: string
}

interface SendResponse {
  inspection?: Inspection
  status?: SendStatusInfo
  database?: string
  email?: string
  webhook?: string
}

interface SentSnapshot {
  plate: string
  vehicleLabel: string
  clientName: string
  clientPhone: string
  kind: 'entry' | 'exit'
  decision: 'accepted' | 'rejected' | null
  quote: QuoteLine[]
  totalEur: number
  damagesCount: number
  includePrices: boolean
  response: SendResponse
}

const COPY: Record<
  Lang,
  {
    stepEntry: string
    stepExit: string
    titleEntry: string
    titleExit: string
    sentTitle: string
    kpiReplace: string
    kpiDamages: string
    kpiTime: string
    quoteHeader: string
    autoBadge: string
    noWork: string
    why: string
    estimatedTotal: string
    exitSummaryHeader: string
    exitDamagesFound: (n: number) => string
    exitCompareHelp: string
    decisionLabel: string
    approved: string
    rejected: string
    clientSection: string
    clientName: string
    clientNamePlaceholder: string
    clientPhone: string
    clientPhonePlaceholder: string
    mechanicNotes: string
    mechanicNotesPlaceholder: string
    reportOptionsHeader: string
    includePrices: string
    includePhotos: string
    includeWhatsapp: string
    sendCta: string
    sending: string
    sentOkTitle: string
    rejectedOkTitle: string
    rejectedHelp: string
    newDamagesAlert: (n: number, list: string) => string
    channelDb: string
    channelEmail: string
    channelWebhook: string
    whatsappCta: string
    newScanCta: string
    voiceSent: string
  }
> = {
  es: {
    stepEntry: 'Paso 4 · Cierre',
    stepExit: 'Salida · Cierre',
    titleEntry: 'Presupuesto y Recepción',
    titleExit: 'Confirmar Salida 360°',
    sentTitle: 'Revisión registrada',
    kpiReplace: 'A cambiar',
    kpiDamages: 'Daños 360°',
    kpiTime: 'Tiempo',
    quoteHeader: 'Presupuesto propuesto',
    autoBadge: 'Automático',
    noWork: 'Sin intervenciones urgentes propuestas.',
    why: 'Por qué',
    estimatedTotal: 'Total estimado (IVA incl.)',
    exitSummaryHeader: 'Comparativa de Salida 360°',
    exitDamagesFound: (n) => `${n} daño${n === 1 ? '' : 's'} registrado${n === 1 ? '' : 's'} en salida`,
    exitCompareHelp:
      'Se contrastan automáticamente con la entrada y el vehículo pasa a estado Entregado.',
    decisionLabel: 'Decisión del cliente',
    approved: 'Aprobado',
    rejected: 'Rechazado',
    clientSection: 'Cliente y notas de taller',
    clientName: 'Nombre del cliente',
    clientNamePlaceholder: 'Ej. Carlos García',
    clientPhone: 'Teléfono (WhatsApp)',
    clientPhonePlaceholder: 'Ej. +34 600 123 456',
    mechanicNotes: 'Notas del mecánico',
    mechanicNotesPlaceholder: 'Observaciones para recepción o cliente...',
    reportOptionsHeader: 'Opciones del informe',
    includePrices: 'Incluir precios desglosados',
    includePhotos: 'Adjuntar fotos y capturas 360°',
    includeWhatsapp: 'Incluir enlace directo WhatsApp',
    sendCta: 'Enviar a recepción y guardar',
    sending: 'Enviando y guardando...',
    sentOkTitle: 'Enviado a recepción correctamente',
    rejectedOkTitle: 'Presupuesto registrado como rechazado',
    rejectedHelp: 'Queda guardado en el historial por seguridad y trazabilidad.',
    newDamagesAlert: (n, list) => `¡Atención! ${n} daño(s) nuevo(s) respecto a la entrada: ${list}`,
    channelDb: 'Base de datos (Tiger)',
    channelEmail: 'Email recepción',
    channelWebhook: 'Webhook taller',
    whatsappCta: 'Enviar presupuesto por WhatsApp',
    newScanCta: 'Escanear otro coche',
    voiceSent: 'Revisión enviada a recepción y guardada.',
  },
  ca: {
    stepEntry: 'Pas 4 · Tancament',
    stepExit: 'Sortida · Tancament',
    titleEntry: 'Pressupost i Recepció',
    titleExit: 'Confirmar Sortida 360°',
    sentTitle: 'Revisió registrada',
    kpiReplace: 'Per canviar',
    kpiDamages: 'Danys 360°',
    kpiTime: 'Temps',
    quoteHeader: 'Pressupost proposat',
    autoBadge: 'Automàtic',
    noWork: 'Sense intervencions urgents proposades.',
    why: 'Per què',
    estimatedTotal: 'Total estimat',
    exitSummaryHeader: 'Comparativa de Sortida 360°',
    exitDamagesFound: (n) => `${n} dany${n === 1 ? '' : 's'} registrat${n === 1 ? '' : 's'} a la sortida`,
    exitCompareHelp: 'Es comparen automàticament amb l’entrada i el cotxe passa a Lliurat.',
    decisionLabel: 'Decisió del client',
    approved: 'Aprovat',
    rejected: 'Rebutjat',
    clientSection: 'Client i notes de taller',
    clientName: 'Nom del client',
    clientNamePlaceholder: 'Ex. Marc Puig',
    clientPhone: 'Telèfon (WhatsApp)',
    clientPhonePlaceholder: 'Ex. +34 600 123 456',
    mechanicNotes: 'Notes del mecànic',
    mechanicNotesPlaceholder: 'Observacions per a recepció...',
    reportOptionsHeader: 'Opcions de l’informe',
    includePrices: 'Incloure preus desglossats',
    includePhotos: 'Adjuntar fotos i captures 360°',
    includeWhatsapp: 'Incloure enllaç directe WhatsApp',
    sendCta: 'Enviar a recepció i desar',
    sending: 'Enviant i desant...',
    sentOkTitle: 'Enviat a recepció correctament',
    rejectedOkTitle: 'Pressupost registrat com a rebutjat',
    rejectedHelp: 'Queda desat a l’historial per traçabilitat.',
    newDamagesAlert: (n, list) => `Atenció! ${n} dany(s) nou(s) respecte a l’entrada: ${list}`,
    channelDb: 'Base de dades (Tiger)',
    channelEmail: 'Email recepció',
    channelWebhook: 'Webhook taller',
    whatsappCta: 'Enviar pressupost per WhatsApp',
    newScanCta: 'Escanejar un altre cotxe',
    voiceSent: 'Revisió enviada a recepció.',
  },
  en: {
    stepEntry: 'Step 4 · Handover',
    stepExit: 'Exit · Handover',
    titleEntry: 'Quote & Reception',
    titleExit: 'Confirm 360° Exit',
    sentTitle: 'Inspection Saved',
    kpiReplace: 'To replace',
    kpiDamages: '360° Damages',
    kpiTime: 'Duration',
    quoteHeader: 'Proposed Quote',
    autoBadge: 'Automatic',
    noWork: 'No urgent interventions required.',
    why: 'Reason',
    estimatedTotal: 'Estimated Total',
    exitSummaryHeader: 'Exit 360° Comparison',
    exitDamagesFound: (n) => `${n} damage${n === 1 ? '' : 's'} logged at exit`,
    exitCompareHelp: 'Automatically compared against check-in and marked as Delivered.',
    decisionLabel: 'Customer decision',
    approved: 'Approved',
    rejected: 'Declined',
    clientSection: 'Customer & workshop notes',
    clientName: 'Customer name',
    clientNamePlaceholder: 'e.g. Alex Smith',
    clientPhone: 'Phone (WhatsApp)',
    clientPhonePlaceholder: 'e.g. +34 600 123 456',
    mechanicNotes: 'Mechanic notes',
    mechanicNotesPlaceholder: 'Notes for front desk or customer...',
    reportOptionsHeader: 'Report options',
    includePrices: 'Include itemised prices',
    includePhotos: 'Include tyre & 360° photos',
    includeWhatsapp: 'Include direct WhatsApp link',
    sendCta: 'Send to reception & save',
    sending: 'Sending & saving...',
    sentOkTitle: 'Sent to reception & saved',
    rejectedOkTitle: 'Logged as declined quote',
    rejectedHelp: 'Stored in inspection history for full traceability.',
    newDamagesAlert: (n, list) => `Alert! ${n} new damage(s) vs check-in: ${list}`,
    channelDb: 'Database (Tiger)',
    channelEmail: 'Reception Email',
    channelWebhook: 'Workshop Webhook',
    whatsappCta: 'Send quote via WhatsApp',
    newScanCta: 'Scan another vehicle',
    voiceSent: 'Inspection sent to reception.',
  },
  fr: {
    stepEntry: 'Étape 4 · Clôture',
    stepExit: 'Sortie · Clôture',
    titleEntry: 'Devis & Réception',
    titleExit: 'Confirmer Sortie 360°',
    sentTitle: 'Inspection enregistrée',
    kpiReplace: 'À changer',
    kpiDamages: 'Dommages 360°',
    kpiTime: 'Durée',
    quoteHeader: 'Devis proposé',
    autoBadge: 'Automatique',
    noWork: 'Aucune intervention urgente proposée.',
    why: 'Pourquoi',
    estimatedTotal: 'Total estimé',
    exitSummaryHeader: 'Comparatif Sortie 360°',
    exitDamagesFound: (n) => `${n} dommage${n === 1 ? '' : 's'} relevé${n === 1 ? '' : 's'} à la sortie`,
    exitCompareHelp: 'Comparé automatiquement à l’entrée et marqué comme Livré.',
    decisionLabel: 'Décision du client',
    approved: 'Approuvé',
    rejected: 'Refusé',
    clientSection: 'Client et notes atelier',
    clientName: 'Nom du client',
    clientNamePlaceholder: 'Ex. Jean Martin',
    clientPhone: 'Téléphone (WhatsApp)',
    clientPhonePlaceholder: 'Ex. +33 6 12 34 56 78',
    mechanicNotes: 'Notes du mécanicien',
    mechanicNotesPlaceholder: 'Observations pour la réception...',
    reportOptionsHeader: 'Options du rapport',
    includePrices: 'Inclure les prix détaillés',
    includePhotos: 'Inclure les photos 360°',
    includeWhatsapp: 'Inclure le lien WhatsApp',
    sendCta: 'Envoyer à la réception et enregistrer',
    sending: 'Envoi en cours...',
    sentOkTitle: 'Envoyé à la réception',
    rejectedOkTitle: 'Devis enregistré comme refusé',
    rejectedHelp: 'Conservé dans l’historique pour la traçabilité.',
    newDamagesAlert: (n, list) => `Attention ! ${n} nouveau(x) dommage(s) : ${list}`,
    channelDb: 'Base de données (Tiger)',
    channelEmail: 'Email réception',
    channelWebhook: 'Webhook atelier',
    whatsappCta: 'Envoyer le devis par WhatsApp',
    newScanCta: 'Scanner une autre voiture',
    voiceSent: 'Inspection envoyée à la réception.',
  },
  pt: {
    stepEntry: 'Passo 4 · Fecho',
    stepExit: 'Saída · Fecho',
    titleEntry: 'Orçamento e Receção',
    titleExit: 'Confirmar Saída 360°',
    sentTitle: 'Revisão registada',
    kpiReplace: 'Para trocar',
    kpiDamages: 'Danos 360°',
    kpiTime: 'Tempo',
    quoteHeader: 'Orçamento proposto',
    autoBadge: 'Automático',
    noWork: 'Sem intervenções urgentes propostas.',
    why: 'Porquê',
    estimatedTotal: 'Total estimado',
    exitSummaryHeader: 'Comparação de Saída 360°',
    exitDamagesFound: (n) => `${n} dano${n === 1 ? '' : 's'} registado${n === 1 ? '' : 's'} na saída`,
    exitCompareHelp: 'Comparado automaticamente com a entrada e marcado como Entregue.',
    decisionLabel: 'Decisão do cliente',
    approved: 'Aprovado',
    rejected: 'Rejeitado',
    clientSection: 'Cliente e notas da oficina',
    clientName: 'Nome do cliente',
    clientNamePlaceholder: 'Ex. João Silva',
    clientPhone: 'Telefone (WhatsApp)',
    clientPhonePlaceholder: 'Ex. +351 912 345 678',
    mechanicNotes: 'Notas do mecânico',
    mechanicNotesPlaceholder: 'Observações para a receção...',
    reportOptionsHeader: 'Opções do relatório',
    includePrices: 'Incluir preços detalhados',
    includePhotos: 'Incluir fotos e capturas 360°',
    includeWhatsapp: 'Incluir link direto WhatsApp',
    sendCta: 'Enviar para receção e guardar',
    sending: 'A enviar e guardar...',
    sentOkTitle: 'Enviado para a receção com sucesso',
    rejectedOkTitle: 'Orçamento registado como rejeitado',
    rejectedHelp: 'Guardado no histórico para rastreabilidade.',
    newDamagesAlert: (n, list) => `Atenção! ${n} novo(s) dano(s) face à entrada: ${list}`,
    channelDb: 'Base de dados (Tiger)',
    channelEmail: 'Email receção',
    channelWebhook: 'Webhook oficina',
    whatsappCta: 'Enviar orçamento por WhatsApp',
    newScanCta: 'Digitalizar outro carro',
    voiceSent: 'Revisão enviada para a receção.',
  },
}

function isChannelOk(val: string | undefined): boolean {
  if (!val) return false
  const low = val.toLowerCase()
  return (
    low.startsWith('ok') ||
    low.startsWith('enviado') ||
    low.startsWith('guardado') ||
    low.startsWith('saved') ||
    low.startsWith('sent')
  )
}

function buildWhatsappUrl(snap: SentSnapshot): string {
  const digits = snap.clientPhone.replace(/\D/g, '')
  const normalizedPhone =
    digits.length === 9 ? `34${digits}` : digits.length > 0 ? digits : ''

  const greeting = snap.clientName.trim()
    ? `Hola ${snap.clientName.trim()},`
    : 'Hola,'
  const vehicle = [snap.plate, snap.vehicleLabel].filter(Boolean).join(' · ')
  const lines: string[] = [
    `${greeting} te enviamos el resumen de revisión en *Rodi Motor Services* para tu vehículo *${vehicle}*.`,
  ]

  if (snap.kind === 'entry') {
    if (snap.quote.length > 0) {
      lines.push('')
      lines.push('*Intervenciones recomendadas:*')
      for (const q of snap.quote) {
        const pricePart = snap.includePrices
          ? ` — ${formatEur(q.unit_price_eur * q.quantity)}`
          : ''
        lines.push(`• ${q.quantity} × ${q.label ?? q.price_code}${pricePart}`)
      }
      if (snap.includePrices) {
        lines.push(`*Total estimado:* ${formatEur(snap.totalEur)}`)
      }
    } else {
      lines.push('Neumáticos revisados sin intervenciones urgentes.')
    }
  } else {
    lines.push(`Inspección 360° de salida completada (${snap.damagesCount} daños registrados).`)
  }

  lines.push('')
  lines.push('Quedamos a tu disposición en tu taller Rodi.')

  const text = encodeURIComponent(lines.join('\n'))
  return normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${text}`
    : `https://wa.me/?text=${text}`
}

export default function SendScreen() {
  const scan = useScan()
  const { draft, settings, updateSettings, reset, navigate } = scan
  const lang: Lang = (scan as { lang?: Lang }).lang ?? draft.language ?? 'es'
  const c = COPY[lang] ?? COPY.es

  const [result, setResult] = useState<Inspection | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentSnapshot, setSentSnapshot] = useState<SentSnapshot | null>(null)

  const settingsObj = (settings ?? {}) as {
    includePrices?: boolean
    includePhotos?: boolean
    includeWhatsapp?: boolean
    receptionEmail?: string
    voice?: boolean
  }

  const includePrices = settingsObj.includePrices ?? true
  const includePhotos = settingsObj.includePhotos ?? true
  const includeWhatsapp = settingsObj.includeWhatsapp ?? true

  const patchDraft = (patch: Partial<ScanDraft>) => {
    const s = scan as unknown as {
      update?: (p: Partial<ScanDraft>) => void
      updateDraft?: (p: Partial<ScanDraft>) => void
      setDraft?: (fn: (prev: ScanDraft) => ScanDraft) => void
    }
    if (typeof s.update === 'function') s.update(patch)
    else if (typeof s.updateDraft === 'function') s.updateDraft(patch)
    else if (typeof s.setDraft === 'function') s.setDraft((prev) => ({ ...prev, ...patch }))
  }

  const evalKey = JSON.stringify([draft.plate, draft.kind, draft.tires, draft.damages])

  useEffect(() => {
    if (sentSnapshot) return
    let cancelled = false
    setError(null)
    const buildInspection = toInspection as (d: ScanDraft, s?: unknown) => Inspection
    api
      .evaluate(buildInspection(draft, settings))
      .then((res) => {
        if (!cancelled) setResult(res)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || 'Error')
      })
    return () => {
      cancelled = true
    }
  }, [evalKey, sentSnapshot])

  const currentDecision: 'accepted' | 'rejected' = draft.decision ?? 'accepted'
  const buildInspection = toInspection as (d: ScanDraft, s?: unknown) => Inspection
  const baseInspection = buildInspection(
    {
      ...draft,
      decision: draft.kind === 'entry' ? currentDecision : null,
    },
    settings,
  )
  const durationSec = baseInspection.duration_seconds
  const clockText = durationSec
    ? `${Math.floor(durationSec / 60)}:${String(durationSec % 60).padStart(2, '0')}`
    : '—'

  async function handleSend() {
    if (sending) return
    setSending(true)
    setError(null)
    try {
      const payload: Inspection = {
        ...baseInspection,
        decision: draft.kind === 'entry' ? currentDecision : null,
        client_name: draft.clientName.trim() || null,
        client_phone: draft.clientPhone.trim() || null,
        mechanic_notes: draft.mechanicNotes.trim() || null,
        report_options: {
          reception_email: settingsObj.receptionEmail || baseInspection.report_options?.reception_email || null,
          include_prices: includePrices,
          include_photos: includePhotos,
          include_whatsapp: includeWhatsapp,
        },
      }

      const sendFn = api.send as unknown as (
        ins: Inspection,
        notify?: boolean,
      ) => Promise<SendResponse>
      const res = await sendFn(payload, true)

      const quoteLines = res.inspection?.quote ?? result?.quote ?? []
      const totalEur = res.inspection?.total_eur ?? result?.total_eur ?? 0
      const snap: SentSnapshot = {
        plate: res.inspection?.plate || draft.plate || 'SIN-MAT',
        vehicleLabel: [draft.brand, draft.model].filter(Boolean).join(' '),
        clientName: draft.clientName,
        clientPhone: draft.clientPhone,
        kind: draft.kind,
        decision: draft.kind === 'entry' ? currentDecision : null,
        quote: quoteLines,
        totalEur,
        damagesCount: draft.damages.length,
        includePrices,
        response: res,
      }

      setSentSnapshot(snap)
      reset()
      ;(haptic as (t?: string) => void)('success')
      if (settingsObj.voice !== false) {
        ;(say as (text: string, l?: Lang) => void)(c.voiceSent, lang)
      }
    } catch (e) {
      ;(haptic as (t?: string) => void)('error')
      setError((e as Error).message || 'Error')
    } finally {
      setSending(false)
    }
  }

  // Confirmation View after successful send
  if (sentSnapshot) {
    const st: SendStatusInfo = sentSnapshot.response.status ?? {
      database: sentSnapshot.response.database ?? 'ok',
      email: sentSnapshot.response.email ?? 'pendiente',
      webhook: sentSnapshot.response.webhook ?? 'omitido',
    }
    const isRejected = sentSnapshot.decision === 'rejected'
    const newDamages = st.new_damages ?? []

    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <ScanHeaderNative
          title={c.sentTitle}
          step={sentSnapshot.kind === 'exit' ? c.stepExit : c.stepEntry}
          onBack={() => {
            reset()
            navigate({ name: 'home' })
          }}
        />

        {/* Hero Status Card */}
        <View
          style={[
            styles.confirmHero,
            isRejected ? styles.confirmHeroRejected : styles.confirmHeroOk,
          ]}
        >
          <Ionicons
            name={isRejected ? 'close-circle' : 'checkmark-circle'}
            size={52}
            color={isRejected ? COLORS.muted : COLORS.okFg}
          />
          <View style={styles.plateChipLarge}>
            <Text style={styles.plateChipLargeText}>{sentSnapshot.plate}</Text>
          </View>
          <Text
            style={[
              styles.confirmHeroTitle,
              { color: isRejected ? COLORS.dark : COLORS.okFg },
            ]}
          >
            {isRejected ? c.rejectedOkTitle : c.sentOkTitle}
          </Text>
          {st.subject ? (
            <Text style={styles.confirmHeroSub}>{st.subject}</Text>
          ) : isRejected ? (
            <Text style={styles.confirmHeroSub}>{c.rejectedHelp}</Text>
          ) : null}
        </View>

        {/* New Exit Damages Alert */}
        {sentSnapshot.kind === 'exit' && newDamages.length > 0 && (
          <View style={styles.errorCard}>
            <Ionicons name="warning" size={20} color={COLORS.dangerFg} />
            <Text style={styles.errorText}>
              {c.newDamagesAlert(newDamages.length, newDamages.join(', '))}
            </Text>
          </View>
        )}

        {/* Channels Status Card (DB, Email, Webhook) */}
        <View style={styles.channelsCard}>
          {(
            [
              { key: 'database', label: c.channelDb, value: st.database ?? 'guardado' },
              { key: 'email', label: c.channelEmail, value: st.email ?? '—' },
              { key: 'webhook', label: c.channelWebhook, value: st.webhook ?? '—' },
            ] as const
          ).map((row, idx) => {
            const ok = isChannelOk(row.value)
            return (
              <View
                key={row.key}
                style={[styles.channelRow, idx < 2 && styles.channelDivider]}
              >
                <View style={styles.channelLabelWrap}>
                  <Ionicons
                    name={ok ? 'checkmark-circle' : 'ellipse-outline'}
                    size={16}
                    color={ok ? COLORS.okFg : COLORS.muted}
                  />
                  <Text style={styles.channelLabel}>{row.label}</Text>
                </View>
                <Text style={[styles.channelVal, ok && styles.channelValOk]}>
                  {row.value}
                </Text>
              </View>
            )
          })}
        </View>

        {/* Direct WhatsApp Button */}
        <Pressable
          onPress={() => {
            ;(haptic as (t?: string) => void)('light')
            const url = buildWhatsappUrl(sentSnapshot)
            void Linking.openURL(url)
          }}
          style={({ pressed }) => [styles.whatsappBtn, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="logo-whatsapp" size={22} color="#FFFFFF" />
          <Text style={styles.whatsappBtnText}>{c.whatsappCta}</Text>
        </Pressable>

        {/* Scan Another Car CTA */}
        <Pressable
          onPress={() => {
            ;(haptic as (t?: string) => void)('light')
            reset()
            navigate({ name: 'home' })
          }}
          style={({ pressed }) => [styles.primaryCta, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="camera" size={20} color={COLORS.dark} />
          <Text style={styles.primaryCtaText}>{c.newScanCta}</Text>
        </Pressable>
      </ScrollView>
    )
  }

  const backRoute: ScreenRoute = draft.kind === 'exit' ? { name: 'video' } : { name: 'summary' }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <ScanHeaderNative
          title={draft.kind === 'exit' ? c.titleExit : c.titleEntry}
          step={draft.kind === 'exit' ? c.stepExit : c.stepEntry}
          onBack={() => navigate(backRoute)}
        />

        {draft.kind === 'entry' ? (
          <>
            {/* KPI Summary Row */}
            <View style={styles.kpiRow}>
              <View style={styles.kpiTile}>
                <Text style={[styles.kpiValue, { color: COLORS.replaceFg }]}>
                  {result?.summary?.tires_replace ?? '—'}
                </Text>
                <Text style={styles.kpiLabel}>{c.kpiReplace}</Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiValue}>{draft.damages.length}</Text>
                <Text style={styles.kpiLabel}>{c.kpiDamages}</Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiValue}>{clockText}</Text>
                <Text style={styles.kpiLabel}>{c.kpiTime}</Text>
              </View>
            </View>

            {/* Quote Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionUpper}>{c.quoteHeader}</Text>
                <View style={styles.autoPill}>
                  <Text style={styles.autoPillText}>{c.autoBadge}</Text>
                </View>
              </View>

              {!result && !error && (
                <ActivityIndicator size="small" color={COLORS.dark} style={{ marginVertical: 8 }} />
              )}

              {result && result.quote.length === 0 && (
                <Text style={styles.emptyQuoteText}>{c.noWork}</Text>
              )}

              {result?.quote.map((q) => (
                <View key={q.price_code} style={styles.quoteLine}>
                  <View style={styles.quoteTopRow}>
                    <Text style={styles.quoteItemTitle}>
                      {q.quantity} × {q.label ?? q.price_code}
                    </Text>
                    <Text style={styles.quoteItemPrice}>
                      {formatEur(q.unit_price_eur * q.quantity)}
                    </Text>
                  </View>
                  {q.reason ? (
                    <Text style={styles.quoteReason}>
                      <Text style={styles.quoteWhyLabel}>{c.why}: </Text>
                      {q.reason}
                    </Text>
                  ) : null}
                </View>
              ))}

              {result && result.quote.length > 0 && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>{c.estimatedTotal}</Text>
                  <Text style={styles.totalValue}>{formatEur(result.total_eur ?? 0)}</Text>
                </View>
              )}
            </View>

            {/* Client Decision Toggle (Aprobado / Rechazado) */}
            <View style={styles.card}>
              <Text style={styles.sectionUpper}>{c.decisionLabel}</Text>
              <View style={styles.decisionRow}>
                <Pressable
                  onPress={() => {
                    ;(haptic as (t?: string) => void)('light')
                    patchDraft({ decision: 'accepted' })
                  }}
                  style={[
                    styles.decisionBtn,
                    currentDecision === 'accepted' && styles.decisionBtnApproved,
                  ]}
                >
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={currentDecision === 'accepted' ? '#FFFFFF' : COLORS.dark}
                  />
                  <Text
                    style={[
                      styles.decisionBtnText,
                      currentDecision === 'accepted' && styles.decisionBtnTextActive,
                    ]}
                  >
                    {c.approved}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    ;(haptic as (t?: string) => void)('light')
                    patchDraft({ decision: 'rejected' })
                  }}
                  style={[
                    styles.decisionBtn,
                    currentDecision === 'rejected' && styles.decisionBtnRejected,
                  ]}
                >
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={currentDecision === 'rejected' ? '#FFFFFF' : COLORS.dark}
                  />
                  <Text
                    style={[
                      styles.decisionBtnText,
                      currentDecision === 'rejected' && styles.decisionBtnTextActive,
                    ]}
                  >
                    {c.rejected}
                  </Text>
                </Pressable>
              </View>
            </View>
          </>
        ) : (
          /* Exit Comparison Summary Card */
          <View style={styles.card}>
            <Text style={styles.sectionUpper}>{c.exitSummaryHeader}</Text>
            <Text style={styles.exitTitleText}>{c.exitDamagesFound(draft.damages.length)}</Text>
            <Text style={styles.exitSubText}>{c.exitCompareHelp}</Text>
          </View>
        )}

        {/* Client Info & Mechanic Notes */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.clientSection}</Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.clientName}</Text>
            <TextInput
              value={draft.clientName}
              onChangeText={(v) => patchDraft({ clientName: v })}
              placeholder={c.clientNamePlaceholder}
              placeholderTextColor={COLORS.muted}
              style={styles.input}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.clientPhone}</Text>
            <TextInput
              value={draft.clientPhone}
              onChangeText={(v) => patchDraft({ clientPhone: v })}
              placeholder={c.clientPhonePlaceholder}
              placeholderTextColor={COLORS.muted}
              keyboardType="phone-pad"
              style={styles.input}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.mechanicNotes}</Text>
            <TextInput
              value={draft.mechanicNotes}
              onChangeText={(v) => patchDraft({ mechanicNotes: v })}
              placeholder={c.mechanicNotesPlaceholder}
              placeholderTextColor={COLORS.muted}
              multiline
              numberOfLines={3}
              style={[styles.input, styles.textArea]}
            />
          </View>
        </View>

        {/* Report Checkboxes */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.reportOptionsHeader}</Text>

          {(
            [
              {
                key: 'includePrices',
                label: c.includePrices,
                checked: includePrices,
                onToggle: () => updateSettings({ includePrices: !includePrices }),
              },
              {
                key: 'includePhotos',
                label: c.includePhotos,
                checked: includePhotos,
                onToggle: () => updateSettings({ includePhotos: !includePhotos }),
              },
              {
                key: 'includeWhatsapp',
                label: c.includeWhatsapp,
                checked: includeWhatsapp,
                onToggle: () => updateSettings({ includeWhatsapp: !includeWhatsapp }),
              },
            ] as const
          ).map((opt, idx) => (
            <Pressable
              key={opt.key}
              onPress={() => {
                ;(haptic as (t?: string) => void)('light')
                opt.onToggle()
              }}
              style={[styles.checkRow, idx < 2 && styles.channelDivider]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: opt.checked }}
            >
              <Text style={styles.checkLabel}>{opt.label}</Text>
              <Ionicons
                name={opt.checked ? 'checkbox' : 'square-outline'}
                size={24}
                color={opt.checked ? COLORS.dark : COLORS.borderStrong}
              />
            </Pressable>
          ))}
        </View>

        {error && (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle" size={18} color={COLORS.dangerFg} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {/* Primary Yellow CTA: Enviar a recepción y guardar */}
        <Pressable
          onPress={() => void handleSend()}
          disabled={sending}
          style={({ pressed }) => [
            styles.primaryCta,
            sending && styles.disabledBtn,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
        >
          {sending ? (
            <ActivityIndicator size="small" color={COLORS.dark} />
          ) : (
            <Ionicons name="send" size={19} color={COLORS.dark} />
          )}
          <Text style={styles.primaryCtaText}>{sending ? c.sending : c.sendCta}</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  screen: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 36,
    gap: 12,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  kpiTile: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 2,
  },
  kpiValue: {
    color: COLORS.dark,
    fontSize: 20,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  kpiLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
    gap: 11,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionUpper: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  autoPill: {
    backgroundColor: COLORS.infoBg,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  autoPillText: {
    color: COLORS.infoFg,
    fontSize: 11,
    fontWeight: '800',
  },
  emptyQuoteText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '600',
  },
  quoteLine: {
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEA',
    paddingBottom: 10,
    gap: 4,
  },
  quoteTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  quoteItemTitle: {
    flex: 1,
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  quoteItemPrice: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  quoteReason: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  quoteWhyLabel: {
    color: COLORS.replaceFg,
    fontWeight: '800',
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  totalLabel: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  totalValue: {
    color: COLORS.dark,
    fontSize: 21,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  decisionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  decisionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#F8F8F7',
  },
  decisionBtnApproved: {
    backgroundColor: COLORS.okSolid,
    borderColor: COLORS.okSolid,
  },
  decisionBtnRejected: {
    backgroundColor: COLORS.dangerSolid,
    borderColor: COLORS.dangerSolid,
  },
  decisionBtnText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
  },
  decisionBtnTextActive: {
    color: '#FFFFFF',
  },
  exitTitleText: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '800',
  },
  exitSubText: {
    color: COLORS.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  fieldGroup: {
    gap: 5,
  },
  fieldLabel: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  input: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.dark,
  },
  textArea: {
    minHeight: 78,
    textAlignVertical: 'top',
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  checkLabel: {
    flex: 1,
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '600',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 12,
    padding: 12,
  },
  errorText: {
    flex: 1,
    color: COLORS.dangerFg,
    fontSize: 13,
    fontWeight: '700',
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: COLORS.yellow,
    borderRadius: 16,
    height: 56,
    paddingHorizontal: 18,
  },
  primaryCtaText: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '900',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  confirmHero: {
    alignItems: 'center',
    borderRadius: 18,
    padding: 22,
    gap: 8,
  },
  confirmHeroOk: {
    backgroundColor: COLORS.okBg,
  },
  confirmHeroRejected: {
    backgroundColor: '#E8E8E4',
  },
  plateChipLarge: {
    borderWidth: 2,
    borderColor: COLORS.dark,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: '#FFFFFF',
    marginTop: 2,
  },
  plateChipLargeText: {
    color: COLORS.dark,
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  confirmHeroTitle: {
    fontSize: 18,
    fontWeight: '900',
    textAlign: 'center',
  },
  confirmHeroSub: {
    color: COLORS.muted,
    fontSize: 13,
    textAlign: 'center',
  },
  channelsCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 15,
    paddingVertical: 6,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 10,
  },
  channelDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEA',
  },
  channelLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  channelLabel: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  channelVal: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '700',
  },
  channelValOk: {
    color: COLORS.okFg,
  },
  whatsappBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: '#1DA851',
    borderRadius: 16,
    height: 54,
    paddingHorizontal: 18,
  },
  whatsappBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.82,
  },
})
