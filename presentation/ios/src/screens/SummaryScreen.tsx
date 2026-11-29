import React, { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, depthStatus, formatMm } from '../theme'
import type {
  Inspection,
  Lang,
  ScanDraft,
  Sidewall,
  TireDraft,
  TirePosition,
  TireResult,
  WearForecast,
} from '../types'
import { api } from '../api'
import { haptic } from '../voice'
import {
  POSITIONS,
  groovesDone,
  sidewallDone,
  tireDepths,
  tireDone,
  tireSizeLabel,
  toInspection,
  useScan,
} from '../store'
import ScanHeaderNative from '../components/ScanHeaderNative'
import CarDiagramNative from '../components/CarDiagramNative'

interface WheelSummaryItem {
  min: number | null
  done: boolean
  sizeLabel: string | null
  status: 'illegal' | 'replace' | 'watch' | 'ok' | 'none'
}

const COPY: Record<
  Lang,
  {
    step: string
    title: string
    evaluating: string
    backendError: string
    noTiresScanned: string
    noTiresSub: string
    quickScanTitle: (n: number) => string
    optionalTreadSkipped: string
    noTreadMeasured: string
    changeN: (n: number) => string
    alignment: string
    watchN: (n: number) => string
    allGood: string
    illegalAlert: string
    ageReplace: (yrs?: number | null) => string
    ageWatch: (yrs?: number | null) => string
    badgeCorrecto: string
    badgePlanificar: string
    badgeCambiar: string
    badgeIlegal: string
    badgeSidewallOk: string
    badgeUnscanned: string
    evenWear: string
    innerLabel: string
    outerLabel: string
    kmRemaining: (km: string) => string
    mixedSizes: (s: string) => string
    forecastTitle: string
    forecastRate: (r: string) => string
    forecastKm3mm: (km: string) => string
    forecastMonths: (m: number) => string
    forecastReadings: (n: number) => string
    video360Title: string
    video360Sub: string
    videoRecorded: string
    damagesBadge: (n: number) => string
    videoOptional: string
    continueSend: string
    wheelNames: Record<TirePosition, string>
  }
> = {
  es: {
    step: 'Paso 2 · Diagnóstico',
    title: 'Resumen de neumáticos',
    evaluating: 'Calculando diagnóstico y desgaste...',
    backendError: 'Error al evaluar',
    noTiresScanned: 'Neumáticos sin escanear',
    noTiresSub: 'Puedes escanear cualquier rueda tocando el esquema o pasar al vídeo 360°.',
    quickScanTitle: (n) => `Lectura rápida de flanco (${n}/4 ruedas)`,
    optionalTreadSkipped: 'Dibujo opcional no medido',
    noTreadMeasured: 'Sin lectura de neumático',
    changeN: (n) => `Sustituir ${n} neumático${n === 1 ? '' : 's'}`,
    alignment: 'Alineación recomendada',
    watchN: (n) => `Planificar cambio en ${n} rueda${n === 1 ? '' : 's'}`,
    allGood: 'Los 4 neumáticos en buen estado',
    illegalAlert: '¡Profundidad inferior al mínimo legal de 1,6 mm!',
    ageReplace: (y) =>
      y ? `DOT ≥ 10 años (${Math.floor(y)} años) · Sustituir por antigüedad` : 'DOT ≥ 10 años · Sustituir',
    ageWatch: (y) =>
      y ? `DOT > 6 años (${Math.floor(y)} años) · Revisar envejecimiento` : 'DOT > 6 años · Revisar',
    badgeCorrecto: 'Correcto',
    badgePlanificar: 'Planificar',
    badgeCambiar: 'Cambiar',
    badgeIlegal: 'Ilegal',
    badgeSidewallOk: 'Flanco OK',
    badgeUnscanned: 'Sin leer',
    evenWear: 'Desgaste uniforme',
    innerLabel: 'Interior',
    outerLabel: 'Exterior',
    kmRemaining: (km) => `~${km} km estimados restantes`,
    mixedSizes: (s) => `Atención: medidas distintas detectadas (${s})`,
    forecastTitle: 'Predicción histórica Tiger DB',
    forecastRate: (r) => `${r} mm / 1.000 km`,
    forecastKm3mm: (km) => `${km} km hasta 3,0 mm`,
    forecastMonths: (m) => `~${m} meses para cambio`,
    forecastReadings: (n) => `${n} visitas`,
    video360Title: 'Vídeo 360° Exterior',
    video360Sub: 'Inspección perimetral de carrocería con IA',
    videoRecorded: 'Vídeo grabado ✓',
    damagesBadge: (n) => `${n} daño${n === 1 ? '' : 's'}`,
    videoOptional: 'Grabar 360°',
    continueSend: 'Continuar: Presupuesto y Recepción',
    wheelNames: {
      FL: 'Delantera izq.',
      FR: 'Delantera der.',
      RL: 'Trasera izq.',
      RR: 'Trasera der.',
    },
  },
  ca: {
    step: 'Pas 2 · Diagnòstic',
    title: 'Resum de pneumàtics',
    evaluating: 'Calculant diagnòstic i desgast...',
    backendError: 'Error d’avaluació',
    noTiresScanned: 'Pneumàtics sense escanejar',
    noTiresSub: 'Pots escanejar qualsevol roda tocant l’esquema o passar al vídeo 360°.',
    quickScanTitle: (n) => `Lectura ràpida de flanc (${n}/4 rodes)`,
    optionalTreadSkipped: 'Dibuix opcional no mesurat',
    noTreadMeasured: 'Sense lectura',
    changeN: (n) => `Substituir ${n} pneumàtic${n === 1 ? '' : 's'}`,
    alignment: 'Alineació recomanada',
    watchN: (n) => `Planificar canvi a ${n} roda${n === 1 ? '' : 'es'}`,
    allGood: 'Els 4 pneumàtics en bon estat',
    illegalAlert: 'Profunditat inferior al mínim legal d’1,6 mm!',
    ageReplace: (y) =>
      y ? `DOT ≥ 10 anys (${Math.floor(y)} anys) · Substituir` : 'DOT ≥ 10 anys · Substituir',
    ageWatch: (y) =>
      y ? `DOT > 6 anys (${Math.floor(y)} anys) · Revisar` : 'DOT > 6 anys · Revisar',
    badgeCorrecto: 'Correcte',
    badgePlanificar: 'Planificar',
    badgeCambiar: 'Canviar',
    badgeIlegal: 'Il·legal',
    badgeSidewallOk: 'Flanc OK',
    badgeUnscanned: 'Sense llegir',
    evenWear: 'Desgast uniforme',
    innerLabel: 'Interior',
    outerLabel: 'Exterior',
    kmRemaining: (km) => `~${km} km restants estimats`,
    mixedSizes: (s) => `Atenció: mides diferents detectades (${s})`,
    forecastTitle: 'Predicció històrica Tiger DB',
    forecastRate: (r) => `${r} mm / 1.000 km`,
    forecastKm3mm: (km) => `${km} km fins a 3,0 mm`,
    forecastMonths: (m) => `~${m} mesos per canvi`,
    forecastReadings: (n) => `${n} visites`,
    video360Title: 'Vídeo 360° Exterior',
    video360Sub: 'Inspecció perimetral de carrosseria amb IA',
    videoRecorded: 'Vídeo gravat ✓',
    damagesBadge: (n) => `${n} dany${n === 1 ? '' : 's'}`,
    videoOptional: 'Gravar 360°',
    continueSend: 'Continuar: Pressupost i Recepció',
    wheelNames: {
      FL: 'Davantera esq.',
      FR: 'Davantera dreta',
      RL: 'Trassera esq.',
      RR: 'Trassera dreta',
    },
  },
  en: {
    step: 'Step 2 · Diagnostics',
    title: 'Tyre Summary',
    evaluating: 'Evaluating tyres and wear...',
    backendError: 'Evaluation error',
    noTiresScanned: 'No tyres scanned',
    noTiresSub: 'Tap any wheel on the diagram to scan or proceed to the 360° walkaround.',
    quickScanTitle: (n) => `Sidewall quick scan (${n}/4 wheels)`,
    optionalTreadSkipped: 'Optional tread depth not measured',
    noTreadMeasured: 'Not scanned',
    changeN: (n) => `Replace ${n} tyre${n === 1 ? '' : 's'}`,
    alignment: 'Wheel alignment advised',
    watchN: (n) => `Monitor ${n} tyre${n === 1 ? '' : 's'}`,
    allGood: 'All 4 tyres in good condition',
    illegalAlert: 'Below 1.6 mm legal minimum tread depth!',
    ageReplace: (y) =>
      y ? `DOT ≥ 10 years (${Math.floor(y)}y) · Replace due to age` : 'DOT ≥ 10 years · Replace',
    ageWatch: (y) =>
      y ? `DOT > 6 years (${Math.floor(y)}y) · Check rubber ageing` : 'DOT > 6 years · Check age',
    badgeCorrecto: 'Good',
    badgePlanificar: 'Plan',
    badgeCambiar: 'Replace',
    badgeIlegal: 'Illegal',
    badgeSidewallOk: 'Sidewall OK',
    badgeUnscanned: 'Unscanned',
    evenWear: 'Even wear',
    innerLabel: 'Inner',
    outerLabel: 'Outer',
    kmRemaining: (km) => `~${km} km estimated remaining`,
    mixedSizes: (s) => `Warning: mixed tyre sizes detected (${s})`,
    forecastTitle: 'Tiger DB Historical Wear Forecast',
    forecastRate: (r) => `${r} mm / 1,000 km`,
    forecastKm3mm: (km) => `${km} km to 3.0 mm`,
    forecastMonths: (m) => `~${m} months to replace`,
    forecastReadings: (n) => `${n} visits`,
    video360Title: 'Exterior 360° Video',
    video360Sub: 'AI walkaround bodywork damage check',
    videoRecorded: 'Video recorded ✓',
    damagesBadge: (n) => `${n} damage${n === 1 ? '' : 's'}`,
    videoOptional: 'Record 360°',
    continueSend: 'Continue: Quote & Reception',
    wheelNames: {
      FL: 'Front Left',
      FR: 'Front Right',
      RL: 'Rear Left',
      RR: 'Rear Right',
    },
  },
  fr: {
    step: 'Étape 2 · Diagnostic',
    title: 'Résumé des pneus',
    evaluating: 'Calcul du diagnostic...',
    backendError: 'Erreur d’évaluation',
    noTiresScanned: 'Pneus non scannés',
    noTiresSub: 'Touchez une roue sur le schéma ou passez à la vidéo 360°.',
    quickScanTitle: (n) => `Lecture rapide des flancs (${n}/4 roues)`,
    optionalTreadSkipped: 'Sculpture optionnelle non mesurée',
    noTreadMeasured: 'Non lu',
    changeN: (n) => `Remplacer ${n} pneu${n === 1 ? '' : 's'}`,
    alignment: 'Géométrie recommandée',
    watchN: (n) => `Surveiller ${n} pneu${n === 1 ? '' : 's'}`,
    allGood: 'Les 4 pneus sont en bon état',
    illegalAlert: 'Profondeur sous le minimum légal de 1,6 mm !',
    ageReplace: (y) =>
      y ? `DOT ≥ 10 ans (${Math.floor(y)} ans) · À remplacer` : 'DOT ≥ 10 ans · À remplacer',
    ageWatch: (y) =>
      y ? `DOT > 6 ans (${Math.floor(y)} ans) · À contrôler` : 'DOT > 6 ans · À contrôler',
    badgeCorrecto: 'Correct',
    badgePlanificar: 'Planifier',
    badgeCambiar: 'Changer',
    badgeIlegal: 'Illégal',
    badgeSidewallOk: 'Flanc OK',
    badgeUnscanned: 'Non lu',
    evenWear: 'Usure régulière',
    innerLabel: 'Intérieur',
    outerLabel: 'Extérieur',
    kmRemaining: (km) => `~${km} km restants estimés`,
    mixedSizes: (s) => `Attention : dimensions mixtes détectées (${s})`,
    forecastTitle: 'Prévision d’usure Tiger DB',
    forecastRate: (r) => `${r} mm / 1 000 km`,
    forecastKm3mm: (km) => `${km} km avant 3,0 mm`,
    forecastMonths: (m) => `~${m} mois avant échange`,
    forecastReadings: (n) => `${n} visites`,
    video360Title: 'Vidéo 360° Extérieur',
    video360Sub: 'Inspection carrosserie par IA',
    videoRecorded: 'Vidéo enregistrée ✓',
    damagesBadge: (n) => `${n} dommage${n === 1 ? '' : 's'}`,
    videoOptional: 'Filmer 360°',
    continueSend: 'Continuer : Devis & Réception',
    wheelNames: {
      FL: 'Avant gauche',
      FR: 'Avant droit',
      RL: 'Arrière gauche',
      RR: 'Arrière droit',
    },
  },
  pt: {
    step: 'Passo 2 · Diagnóstico',
    title: 'Resumo de pneus',
    evaluating: 'A calcular diagnóstico...',
    backendError: 'Erro ao avaliar',
    noTiresScanned: 'Pneus não digitalizados',
    noTiresSub: 'Toque numa roda no esquema ou avance para o vídeo 360°.',
    quickScanTitle: (n) => `Leitura rápida de flanco (${n}/4 rodas)`,
    optionalTreadSkipped: 'Piso opcional não medido',
    noTreadMeasured: 'Sem leitura',
    changeN: (n) => `Substituir ${n} pneu${n === 1 ? '' : 's'}`,
    alignment: 'Alinhamento recomendado',
    watchN: (n) => `Planear troca em ${n} roda${n === 1 ? '' : 's'}`,
    allGood: 'Os 4 pneus em bom estado',
    illegalAlert: 'Profundidade abaixo do mínimo legal de 1,6 mm!',
    ageReplace: (y) =>
      y ? `DOT ≥ 10 anos (${Math.floor(y)} anos) · Substituir` : 'DOT ≥ 10 anos · Substituir',
    ageWatch: (y) =>
      y ? `DOT > 6 anos (${Math.floor(y)} anos) · Rever` : 'DOT > 6 anos · Rever',
    badgeCorrecto: 'Correto',
    badgePlanificar: 'Planear',
    badgeCambiar: 'Trocar',
    badgeIlegal: 'Ilegal',
    badgeSidewallOk: 'Flanco OK',
    badgeUnscanned: 'Sem ler',
    evenWear: 'Desgaste uniforme',
    innerLabel: 'Interior',
    outerLabel: 'Exterior',
    kmRemaining: (km) => `~${km} km restantes estimados`,
    mixedSizes: (s) => `Atenção: medidas diferentes detetadas (${s})`,
    forecastTitle: 'Previsão histórica Tiger DB',
    forecastRate: (r) => `${r} mm / 1.000 km`,
    forecastKm3mm: (km) => `${km} km até 3,0 mm`,
    forecastMonths: (m) => `~${m} meses para troca`,
    forecastReadings: (n) => `${n} visitas`,
    video360Title: 'Vídeo 360° Exterior',
    video360Sub: 'Inspeção exterior de carroçaria com IA',
    videoRecorded: 'Vídeo gravado ✓',
    damagesBadge: (n) => `${n} dano${n === 1 ? '' : 's'}`,
    videoOptional: 'Gravar 360°',
    continueSend: 'Continuar: Orçamento e Receção',
    wheelNames: {
      FL: 'Dianteira esq.',
      FR: 'Dianteira dir.',
      RL: 'Traseira esq.',
      RR: 'Traseira dir.',
    },
  },
}

function minOfDepths(vals: Array<number | null | undefined>): number | null {
  const valid = vals.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
  return valid.length > 0 ? Math.min(...valid) : null
}

function formatDotText(sw: Sidewall | null | undefined): string | null {
  if (!sw?.dot) return null
  if (typeof sw.dot === 'string') return `DOT ${sw.dot}`
  const d = sw.dot as unknown as Record<string, unknown>
  const week = typeof d.week === 'number' ? String(d.week).padStart(2, '0') : null
  const year = typeof d.year === 'number' ? String(d.year) : null
  if (week && year) return `DOT ${week}/${year}`
  if (year) return `DOT ${year}`
  if (typeof d.raw === 'string' && d.raw) return `DOT ${d.raw}`
  if (typeof d.code === 'string' && d.code) return `DOT ${d.code}`
  return null
}

function buildSpecLine(draftTire: TireDraft, sw: Sidewall | null | undefined): string | null {
  const size =
    sw?.width_mm
      ? `${sw.width_mm}/${sw.aspect_ratio ?? '?'} R${sw.rim_inches ?? '?'}${
          sw.load_index ? ` ${sw.load_index}${sw.speed_rating ?? ''}` : ''
        }`
      : tireSizeLabel(draftTire)
  const brand = sw?.brand && size !== sw.brand ? sw.brand : null
  const dot = formatDotText(sw)
  const parts = [size, brand, dot].filter(Boolean) as string[]
  return parts.length > 0 ? parts.join(' · ') : null
}

function detectAgeIssue(
  sw: Sidewall | null | undefined,
  reasons: string[],
  c: (typeof COPY)['es'],
): { level: 'replace' | 'watch'; text: string } | null {
  const ageYears = sw?.dot?.age_years ?? null
  if ((typeof ageYears === 'number' && ageYears >= 10) || sw?.age_status === 'sustituir') {
    return { level: 'replace', text: c.ageReplace(ageYears) }
  }
  if (
    (typeof ageYears === 'number' && ageYears > 6) ||
    sw?.age_status === 'revisar' ||
    reasons.includes('old_tire')
  ) {
    return { level: 'watch', text: c.ageWatch(ageYears) }
  }
  return null
}

export default function SummaryScreen() {
  const scan = useScan()
  const { draft, settings, navigate } = scan
  const lang: Lang = (scan as { lang?: Lang }).lang ?? draft.language ?? 'es'
  const c = COPY[lang] ?? COPY.es

  const [result, setResult] = useState<Inspection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [forecasts, setForecasts] = useState<WearForecast[]>([])

  const evalKey = JSON.stringify([draft.plate, draft.kind, draft.tires, draft.damages])

  useEffect(() => {
    let cancelled = false
    setError(null)
    const buildInspection = toInspection as (d: ScanDraft, s?: unknown) => Inspection
    const inspection = buildInspection(draft, settings)

    api
      .evaluate(inspection)
      .then((res) => {
        if (!cancelled) setResult(res)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message || 'Error')
      })

    if (draft.plate.trim().length > 0) {
      api
        .wearForecast(draft.plate, inspection)
        .then((fc) => {
          if (!cancelled) setForecasts(Array.isArray(fc) ? fc : [])
        })
        .catch(() => {
          if (!cancelled) setForecasts([])
        })
    } else {
      setForecasts([])
    }

    return () => {
      cancelled = true
    }
  }, [evalKey])

  const wheels = Object.fromEntries(
    POSITIONS.map((p) => {
      const tr = draft.tires[p]
      const d = tireDepths(tr)
      const min = minOfDepths([d.inner, d.center, d.outer])
      return [
        p,
        {
          min,
          done: tireDone(tr) || sidewallDone(tr) || groovesDone(tr),
          sizeLabel: tireSizeLabel(tr),
          status: depthStatus(min),
        },
      ]
    }),
  ) as Record<TirePosition, WheelSummaryItem>

  const anyTreadMeasured = POSITIONS.some((p) => wheels[p].min !== null)
  const sidewallsCount = POSITIONS.filter((p) => sidewallDone(draft.tires[p])).length
  const anyWheelScanned = anyTreadMeasured || sidewallsCount > 0
  const isSidewallOnlyMode = !anyTreadMeasured && sidewallsCount > 0

  const replaceList = result?.tires.filter((x) => x.status === 'replace') ?? []
  const watchList = result?.tires.filter((x) => x.status === 'watch') ?? []
  const illegalAny =
    Boolean(result?.tires.some((x) => x.reasons.includes('below_legal_min'))) ||
    POSITIONS.some((p) => {
      const m = wheels[p].min
      return m !== null && m < 1.6
    })
  const alignmentNeeded = Boolean(result?.quote.some((q) => q.price_code === 'alignment'))

  // Collect DOT age warnings across all wheels
  const wheelAgeIssues = POSITIONS.map((p) => {
    const trRes = result?.tires.find((x) => x.position === p)
    const sw = trRes?.sidewall ?? draft.tires[p].sidewall
    return detectAgeIssue(sw, trRes?.reasons ?? [], c)
  }).filter((v): v is { level: 'replace' | 'watch'; text: string } => v !== null)

  // Representative spec line for quick sidewall banner
  const quickSpecSample = POSITIONS.map((p) => {
    const trRes = result?.tires.find((x) => x.position === p)
    return buildSpecLine(draft.tires[p], trRes?.sidewall ?? draft.tires[p].sidewall)
  }).find(Boolean)

  const sizesSet = new Set(
    POSITIONS.map((p) => draft.tires[p].sidewall)
      .filter((s) => s?.width_mm)
      .map((s) => `${s!.width_mm}/${s!.aspect_ratio ?? '?'} R${s!.rim_inches ?? '?'}`),
  )

  const goWheel = (pos: TirePosition) => {
    ;(haptic as (t?: string) => void)('light')
    navigate({ name: 'tireScan', position: pos })
  }

  // Determine Banner Variant across the 3 scan modes
  let bannerBg: string = COLORS.okBg
  let bannerFg: string = COLORS.okFg
  let bannerIcon: keyof typeof Ionicons.glyphMap = 'checkmark-circle'
  let bannerTitle = c.allGood
  let bannerLines: string[] = []

  if (!anyWheelScanned) {
    // Mode 1: 0/4 wheels scanned
    bannerBg = '#E8E8E4'
    bannerFg = COLORS.text
    bannerIcon = 'speedometer-outline'
    bannerTitle = c.noTiresScanned
    bannerLines = [c.noTiresSub]
  } else if (isSidewallOnlyMode) {
    // Mode 2: Sidewall-Only Quick Scan (tread === null, sidewalls read)
    const hasAgeReplace = wheelAgeIssues.some((a) => a.level === 'replace')
    const hasAgeWarn = wheelAgeIssues.length > 0
    bannerBg = hasAgeReplace ? COLORS.replaceBg : hasAgeWarn ? COLORS.warnBg : COLORS.okBg
    bannerFg = hasAgeReplace ? COLORS.replaceFg : hasAgeWarn ? COLORS.warnFg : COLORS.okFg
    bannerIcon = hasAgeWarn ? 'warning' : 'checkmark-circle'
    bannerTitle = c.quickScanTitle(sidewallsCount)
    bannerLines = [
      ...(quickSpecSample ? [quickSpecSample] : []),
      ...(wheelAgeIssues.length > 0 ? [wheelAgeIssues[0].text] : []),
      c.optionalTreadSkipped,
    ]
  } else {
    // Mode 3: 2-Zone Coin Tread Scan
    if (illegalAny) {
      bannerBg = COLORS.dangerBg
      bannerFg = COLORS.dangerFg
      bannerIcon = 'alert-circle'
      bannerTitle =
        replaceList.length > 0
          ? `${c.changeN(replaceList.length)}${alignmentNeeded ? ` + ${c.alignment}` : ''}`
          : c.illegalAlert
      bannerLines = [c.illegalAlert]
    } else if (replaceList.length > 0) {
      bannerBg = COLORS.replaceBg
      bannerFg = COLORS.replaceFg
      bannerIcon = 'warning'
      bannerTitle = `${c.changeN(replaceList.length)}${alignmentNeeded ? ` · ${c.alignment}` : ''}`
      if (wheelAgeIssues.length > 0) bannerLines = [wheelAgeIssues[0].text]
    } else if (watchList.length > 0 || wheelAgeIssues.length > 0) {
      bannerBg = COLORS.warnBg
      bannerFg = COLORS.warnFg
      bannerIcon = 'alert-circle-outline'
      bannerTitle = watchList.length > 0 ? c.watchN(watchList.length) : wheelAgeIssues[0].text
    } else {
      bannerBg = COLORS.okBg
      bannerFg = COLORS.okFg
      bannerIcon = 'checkmark-circle'
      bannerTitle = c.allGood
    }
  }

  const tiresToRender: TireResult[] =
    result?.tires ??
    POSITIONS.map((p) => ({
      position: p,
      sidewall: draft.tires[p].sidewall,
      tread: null,
      status: 'ok',
      reasons: [],
      recommended_actions: [],
    }))

  const activeDamagesCount = draft.damages.length
  const hasVideoRecorded = Boolean(draft.videoUrl) || activeDamagesCount > 0

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <ScanHeaderNative
        title={c.title}
        step={c.step}
        onBack={() => navigate({ name: 'tires' })}
      />

      {!result && !error && (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="small" color={COLORS.dark} />
          <Text style={styles.loadingText}>{c.evaluating}</Text>
        </View>
      )}

      {error && (
        <View style={styles.errorCard}>
          <Ionicons name="alert-circle" size={18} color={COLORS.dangerFg} />
          <Text style={styles.errorText}>
            {c.backendError}: {error}
          </Text>
        </View>
      )}

      {/* Mode-aware Summary Banner */}
      <View style={[styles.banner, { backgroundColor: bannerBg }]}>
        <Ionicons name={bannerIcon} size={28} color={bannerFg} />
        <View style={styles.bannerBody}>
          <Text style={[styles.bannerTitle, { color: bannerFg }]}>{bannerTitle}</Text>
          {bannerLines.map((line, i) => (
            <Text key={i} style={[styles.bannerSub, { color: bannerFg }]}>
              {line}
            </Text>
          ))}
        </View>
      </View>

      {/* Interactive Top-Down Car Diagram */}
      <CarDiagramNative
        wheels={wheels}
        onSelect={goWheel}
      />

      {/* Mixed Tyre Sizes Alert */}
      {sizesSet.size > 1 && (
        <View style={styles.mixedCard}>
          <Ionicons name="warning-outline" size={18} color={COLORS.warnFg} />
          <Text style={styles.mixedText}>{c.mixedSizes([...sizesSet].join(', '))}</Text>
        </View>
      )}

      {/* Per-Wheel Diagnostic Breakdown */}
      <View style={styles.wheelsListCard}>
        {tiresToRender.map((tr, idx) => {
          const draftTire = draft.tires[tr.position]
          const sw = tr.sidewall ?? draftTire.sidewall
          const specLine = buildSpecLine(draftTire, sw)
          const d = tireDepths(draftTire)
          const innerMm = tr.tread?.depth_mm?.inner ?? d.inner
          const outerMm = tr.tread?.depth_mm?.outer ?? d.outer
          const minMm = tr.tread?.min_depth_mm ?? wheels[tr.position].min
          const ageIssue = detectAgeIssue(sw, tr.reasons, c)

          const dStatus = depthStatus(minMm)
          let badgeText = c.badgeUnscanned
          let badgeBg: string = '#EDEDEA'
          let badgeFg: string = COLORS.muted

          if (minMm !== null) {
            if (dStatus === 'illegal' || tr.reasons.includes('below_legal_min')) {
              badgeText = c.badgeIlegal
              badgeBg = COLORS.dangerBg
              badgeFg = COLORS.dangerFg
            } else if (dStatus === 'replace' || tr.status === 'replace') {
              badgeText = c.badgeCambiar
              badgeBg = COLORS.replaceBg
              badgeFg = COLORS.replaceFg
            } else if (dStatus === 'watch' || tr.status === 'watch') {
              badgeText = c.badgePlanificar
              badgeBg = COLORS.warnBg
              badgeFg = COLORS.warnFg
            } else {
              badgeText = c.badgeCorrecto
              badgeBg = COLORS.okBg
              badgeFg = COLORS.okFg
            }
          } else if (ageIssue?.level === 'replace' || tr.status === 'replace') {
            badgeText = c.badgeCambiar
            badgeBg = COLORS.replaceBg
            badgeFg = COLORS.replaceFg
          } else if (ageIssue?.level === 'watch' || tr.status === 'watch') {
            badgeText = c.badgePlanificar
            badgeBg = COLORS.warnBg
            badgeFg = COLORS.warnFg
          } else if (sidewallDone(draftTire)) {
            badgeText = c.badgeSidewallOk
            badgeBg = COLORS.okBg
            badgeFg = COLORS.okFg
          }

          const hasBothZones = innerMm !== null && outerMm !== null
          const wearExplanation = tr.wear_explanation || (hasBothZones ? c.evenWear : null)

          return (
            <Pressable
              key={tr.position}
              onPress={() => goWheel(tr.position)}
              style={({ pressed }) => [
                styles.wheelRow,
                idx < tiresToRender.length - 1 && styles.wheelRowDivider,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.wheelTopLine}>
                <View style={styles.wheelNameGroup}>
                  <View style={styles.posCodeBadge}>
                    <Text style={styles.posCodeText}>{draftTire.code || tr.position}</Text>
                  </View>
                  <Text style={styles.wheelName}>{c.wheelNames[tr.position]}</Text>
                </View>

                <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                  <Text style={[styles.statusBadgeText, { color: badgeFg }]}>{badgeText}</Text>
                </View>
              </View>

              {specLine && <Text style={styles.specText}>{specLine}</Text>}

              {minMm !== null ? (
                <View style={styles.treadDetailsWrap}>
                  <View style={styles.depthZonesRow}>
                    <Text style={styles.minDepthText}>{formatMm(minMm)} mm mín.</Text>
                    <Text style={styles.zoneBreakdownText}>
                      {[
                        innerMm !== null ? `${c.innerLabel} ${formatMm(innerMm)} mm` : null,
                        outerMm !== null ? `${c.outerLabel} ${formatMm(outerMm)} mm` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                  {wearExplanation && (
                    <Text
                      style={[
                        styles.wearText,
                        tr.wear_explanation && tr.wear_explanation !== 'Desgaste uniforme'
                          ? styles.wearWarnText
                          : null,
                      ]}
                    >
                      {wearExplanation}
                    </Text>
                  )}
                </View>
              ) : (
                <Text style={styles.optionalSubText}>
                  {sidewallDone(draftTire) ? c.optionalTreadSkipped : c.noTreadMeasured}
                </Text>
              )}

              {typeof tr.remaining_km_estimate === 'number' && (
                <View style={styles.kmRow}>
                  <Ionicons name="speedometer-outline" size={14} color={COLORS.muted} />
                  <Text style={styles.kmText}>
                    {c.kmRemaining(tr.remaining_km_estimate.toLocaleString('es-ES'))}
                  </Text>
                </View>
              )}

              {ageIssue && (
                <View style={styles.ageWarnRow}>
                  <Ionicons
                    name="warning"
                    size={14}
                    color={ageIssue.level === 'replace' ? COLORS.replaceFg : COLORS.warnFg}
                  />
                  <Text
                    style={[
                      styles.ageWarnText,
                      { color: ageIssue.level === 'replace' ? COLORS.replaceFg : COLORS.warnFg },
                    ]}
                  >
                    {ageIssue.text}
                  </Text>
                </View>
              )}
            </Pressable>
          )
        })}
      </View>

      {/* Tiger Historical Wear Forecast */}
      {forecasts.length > 0 && (
        <View style={styles.forecastCard}>
          <View style={styles.forecastHeader}>
            <Ionicons name="trending-down" size={18} color={COLORS.infoFg} />
            <Text style={styles.forecastTitle}>{c.forecastTitle}</Text>
          </View>
          {forecasts.map((fc) => (
            <View key={fc.position} style={styles.forecastRow}>
              <Text style={styles.forecastWheel}>{c.wheelNames[fc.position]}</Text>
              <View style={styles.forecastDetails}>
                <Text style={styles.forecastPrimary}>
                  {formatMm(fc.current_mm)} mm
                  {typeof fc.mm_per_1000km === 'number'
                    ? ` · ${c.forecastRate(fc.mm_per_1000km.toFixed(2).replace('.', ','))}`
                    : ''}
                </Text>
                <Text style={styles.forecastMeta}>
                  {[
                    typeof fc.km_to_3mm === 'number'
                      ? c.forecastKm3mm(Math.round(fc.km_to_3mm).toLocaleString('es-ES'))
                      : null,
                    typeof fc.months_to_replace === 'number'
                      ? c.forecastMonths(Math.round(fc.months_to_replace))
                      : null,
                    fc.readings_count > 0 ? c.forecastReadings(fc.readings_count) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Prominent Vídeo 360° Exterior Card */}
      <Pressable
        onPress={() => {
          ;(haptic as (t?: string) => void)('light')
          navigate({ name: 'video' })
        }}
        style={({ pressed }) => [styles.videoCard, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <View style={styles.videoIconBox}>
          <Ionicons name="videocam" size={24} color={COLORS.yellow} />
        </View>
        <View style={styles.videoBody}>
          <Text style={styles.videoTitle}>{c.video360Title}</Text>
          <Text style={styles.videoSub}>{c.video360Sub}</Text>
        </View>
        <View
          style={[
            styles.videoBadge,
            hasVideoRecorded ? styles.videoBadgeDone : styles.videoBadgeIdle,
          ]}
        >
          <Text
            style={[
              styles.videoBadgeText,
              hasVideoRecorded ? styles.videoBadgeTextDone : styles.videoBadgeTextIdle,
            ]}
          >
            {activeDamagesCount > 0
              ? c.damagesBadge(activeDamagesCount)
              : draft.videoUrl
                ? c.videoRecorded
                : c.videoOptional}
          </Text>
        </View>
      </Pressable>

      {/* Primary Yellow CTA: Continuar: Presupuesto y Recepción */}
      <Pressable
        onPress={() => {
          ;(haptic as (t?: string) => void)('light')
          navigate({ name: 'send' })
        }}
        style={({ pressed }) => [styles.primaryCta, pressed && styles.pressed]}
        accessibilityRole="button"
      >
        <Text style={styles.primaryCtaText}>{c.continueSend}</Text>
        <Ionicons name="arrow-forward" size={20} color={COLORS.dark} />
      </Pressable>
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
    paddingBottom: 34,
    gap: 12,
  },
  loadingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
  },
  loadingText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '600',
  },
  errorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 14,
    padding: 12,
  },
  errorText: {
    flex: 1,
    color: COLORS.dangerFg,
    fontSize: 13,
    fontWeight: '600',
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: 16,
    padding: 15,
  },
  bannerBody: {
    flex: 1,
    gap: 3,
  },
  bannerTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  bannerSub: {
    fontSize: 13,
    fontWeight: '600',
    opacity: 0.92,
  },
  mixedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.warnBg,
    borderRadius: 12,
    padding: 12,
  },
  mixedText: {
    flex: 1,
    color: COLORS.warnFg,
    fontSize: 13,
    fontWeight: '700',
  },
  wheelsListCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
  },
  wheelRow: {
    paddingVertical: 13,
    gap: 5,
  },
  wheelRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEA',
  },
  wheelTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  wheelNameGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  posCodeBadge: {
    backgroundColor: COLORS.dark,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  posCodeText: {
    color: COLORS.yellow,
    fontSize: 11,
    fontWeight: '800',
  },
  wheelName: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  specText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  treadDetailsWrap: {
    gap: 2,
  },
  depthZonesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  minDepthText: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  zoneBreakdownText: {
    color: COLORS.muted,
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  wearText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  wearWarnText: {
    color: COLORS.warnFg,
    fontWeight: '700',
  },
  optionalSubText: {
    color: COLORS.muted,
    fontSize: 13,
    fontStyle: 'italic',
  },
  kmRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  kmText: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  ageWarnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  ageWarnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  forecastCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  forecastHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  forecastTitle: {
    color: COLORS.infoFg,
    fontSize: 14,
    fontWeight: '800',
  },
  forecastRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#EDEDEA',
    paddingTop: 8,
  },
  forecastWheel: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
    width: 105,
  },
  forecastDetails: {
    flex: 1,
    alignItems: 'flex-end',
    gap: 2,
  },
  forecastPrimary: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '800',
  },
  forecastMeta: {
    color: COLORS.muted,
    fontSize: 12,
  },
  videoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: COLORS.dark,
    padding: 14,
  },
  videoIconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.dark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBody: {
    flex: 1,
    gap: 2,
  },
  videoTitle: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '800',
  },
  videoSub: {
    color: COLORS.muted,
    fontSize: 12,
  },
  videoBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  videoBadgeDone: {
    backgroundColor: COLORS.okBg,
  },
  videoBadgeIdle: {
    backgroundColor: '#ECECEE',
  },
  videoBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  videoBadgeTextDone: {
    color: COLORS.okFg,
  },
  videoBadgeTextIdle: {
    color: COLORS.dark,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.yellow,
    borderRadius: 16,
    height: 56,
    paddingHorizontal: 18,
    marginTop: 2,
  },
  primaryCtaText: {
    color: COLORS.dark,
    fontSize: 16,
    fontWeight: '900',
  },
  pressed: {
    opacity: 0.8,
  },
})
