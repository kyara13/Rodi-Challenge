import React, { useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS } from '../theme'
import type { Lang } from '../types'
import { api, getApiUrl, setApiUrlOverride } from '../api'
import { haptic, stopVoice } from '../voice'
import { useScan } from '../store'

const LANGUAGES: Lang[] = ['es', 'ca', 'en', 'fr', 'pt']

interface HealthResult {
  status?: string
  ok?: boolean
  gemini_ready?: boolean
  gemini_key_loaded?: boolean
  gemini_model?: string | null
}

const COPY: Record<
  Lang,
  {
    title: string
    appSection: string
    languageLabel: string
    voiceLabel: string
    voiceHelp: string
    workshopSection: string
    mechanicLabel: string
    mechanicPlaceholder: string
    receptionEmailLabel: string
    receptionEmailPlaceholder: string
    reportDefaultsSection: string
    includePrices: string
    includePhotos: string
    includeWhatsapp: string
    serverSection: string
    activeServerLabel: string
    overrideLabel: string
    overridePlaceholder: string
    applyOverride: string
    resetAuto: string
    testConnection: string
    testing: string
    connectedReady: (model: string) => string
    connectedNoGemini: string
  }
> = {
  es: {
    title: 'Ajustes',
    appSection: 'Idioma y asistencia',
    languageLabel: 'Idioma de la aplicación',
    voiceLabel: 'Voz de guía',
    voiceHelp: 'Instrucciones habladas paso a paso durante la revisión.',
    workshopSection: 'Taller y recepción',
    mechanicLabel: 'Nombre del mecánico',
    mechanicPlaceholder: 'Ej. Jordi Vila',
    receptionEmailLabel: 'Email de recepción',
    receptionEmailPlaceholder: 'recepcion@rodi.es',
    reportDefaultsSection: 'Opciones por defecto del informe',
    includePrices: 'Incluir precios en el presupuesto',
    includePhotos: 'Adjuntar fotos y capturas 360°',
    includeWhatsapp: 'Activar envío rápido por WhatsApp',
    serverSection: 'Conexión al servidor Mac / Backend',
    activeServerLabel: 'URL activa',
    overrideLabel: 'URL manual del servidor (opcional)',
    overridePlaceholder: 'http://192.168.1.50:8000',
    applyOverride: 'Guardar URL',
    resetAuto: 'Restablecer automático',
    testConnection: 'Probar conexión',
    testing: 'Comprobando servidor...',
    connectedReady: (model) => `✓ Conectado · Gemini listo (${model})`,
    connectedNoGemini: '✓ Conectado al backend · Falta configurar Gemini/ADC',
  },
  ca: {
    title: 'Ajustos',
    appSection: 'Idioma i assistència',
    languageLabel: 'Idioma de l’aplicació',
    voiceLabel: 'Veu de guia',
    voiceHelp: 'Instruccions parlades pas a pas durant la revisió.',
    workshopSection: 'Taller i recepció',
    mechanicLabel: 'Nom del mecànic',
    mechanicPlaceholder: 'Ex. Jordi Vila',
    receptionEmailLabel: 'Email de recepció',
    receptionEmailPlaceholder: 'recepcio@rodi.cat',
    reportDefaultsSection: 'Opcions per defecte de l’informe',
    includePrices: 'Incloure preus al pressupost',
    includePhotos: 'Adjuntar fotos i captures 360°',
    includeWhatsapp: 'Activar enviament ràpid per WhatsApp',
    serverSection: 'Connexió al servidor Mac / Backend',
    activeServerLabel: 'URL activa',
    overrideLabel: 'URL manual del servidor (opcional)',
    overridePlaceholder: 'http://192.168.1.50:8000',
    applyOverride: 'Desar URL',
    resetAuto: 'Restablir automàtic',
    testConnection: 'Provar connexió',
    testing: 'Comprovant servidor...',
    connectedReady: (model) => `✓ Connectat · Gemini llest (${model})`,
    connectedNoGemini: '✓ Connectat al backend · Manca Gemini/ADC',
  },
  en: {
    title: 'Settings',
    appSection: 'Language & guidance',
    languageLabel: 'App language',
    voiceLabel: 'Voice guidance',
    voiceHelp: 'Spoken step-by-step prompts while scanning.',
    workshopSection: 'Workshop & reception',
    mechanicLabel: 'Mechanic name',
    mechanicPlaceholder: 'e.g. Jordi Vila',
    receptionEmailLabel: 'Reception email',
    receptionEmailPlaceholder: 'reception@rodi.es',
    reportDefaultsSection: 'Default report options',
    includePrices: 'Include itemised quote prices',
    includePhotos: 'Attach tyre & 360° photos',
    includeWhatsapp: 'Enable quick WhatsApp sharing',
    serverSection: 'Mac / Backend Server Connection',
    activeServerLabel: 'Active URL',
    overrideLabel: 'Manual server URL override (optional)',
    overridePlaceholder: 'http://192.168.1.50:8000',
    applyOverride: 'Save URL',
    resetAuto: 'Reset to automatic',
    testConnection: 'Test connection',
    testing: 'Checking backend...',
    connectedReady: (model) => `✓ Conectado · Gemini listo (${model})`,
    connectedNoGemini: '✓ Connected · Gemini credentials not loaded',
  },
  fr: {
    title: 'Réglages',
    appSection: 'Langue et guidage',
    languageLabel: 'Langue de l’application',
    voiceLabel: 'Voix de guidage',
    voiceHelp: 'Instructions vocales étape par étape.',
    workshopSection: 'Atelier et réception',
    mechanicLabel: 'Nom du mécanicien',
    mechanicPlaceholder: 'Ex. Marc Laurent',
    receptionEmailLabel: 'Email de réception',
    receptionEmailPlaceholder: 'reception@rodi.fr',
    reportDefaultsSection: 'Options par défaut du rapport',
    includePrices: 'Inclure les prix dans le devis',
    includePhotos: 'Joindre les photos 360°',
    includeWhatsapp: 'Activer le partage WhatsApp',
    serverSection: 'Connexion serveur Mac / Backend',
    activeServerLabel: 'URL active',
    overrideLabel: 'URL manuelle du serveur (optionnel)',
    overridePlaceholder: 'http://192.168.1.50:8000',
    applyOverride: 'Enregistrer l’URL',
    resetAuto: 'Réinitialiser auto',
    testConnection: 'Tester la connexion',
    testing: 'Vérification...',
    connectedReady: (model) => `✓ Conectado · Gemini listo (${model})`,
    connectedNoGemini: '✓ Connecté · Gemini non configuré',
  },
  pt: {
    title: 'Definições',
    appSection: 'Idioma e assistência',
    languageLabel: 'Idioma da aplicação',
    voiceLabel: 'Voz de guia',
    voiceHelp: 'Instruções faladas passo a passo durante a revisão.',
    workshopSection: 'Oficina e receção',
    mechanicLabel: 'Nome do mecânico',
    mechanicPlaceholder: 'Ex. Rui Costa',
    receptionEmailLabel: 'Email da receção',
    receptionEmailPlaceholder: 'rececao@rodi.pt',
    reportDefaultsSection: 'Opções padrão do relatório',
    includePrices: 'Incluir preços no orçamento',
    includePhotos: 'Anexar fotos e capturas 360°',
    includeWhatsapp: 'Ativar envio rápido por WhatsApp',
    serverSection: 'Ligação ao servidor Mac / Backend',
    activeServerLabel: 'URL ativo',
    overrideLabel: 'URL manual do servidor (opcional)',
    overridePlaceholder: 'http://192.168.1.50:8000',
    applyOverride: 'Guardar URL',
    resetAuto: 'Repor automático',
    testConnection: 'Testar ligação',
    testing: 'A verificar servidor...',
    connectedReady: (model) => `✓ Conectado · Gemini listo (${model})`,
    connectedNoGemini: '✓ Ligado ao backend · Falta Gemini/ADC',
  },
}

export default function SettingsScreen() {
  const scan = useScan()
  const { settings, updateSettings, setLang } = scan
  const lang: Lang = (scan as { lang?: Lang }).lang ?? scan.draft.language ?? 'es'
  const c = COPY[lang] ?? COPY.es

  const settingsObj = (settings ?? {}) as {
    mechanic?: string
    receptionEmail?: string
    voice?: boolean
    includePrices?: boolean
    includePhotos?: boolean
    includeWhatsapp?: boolean
    apiUrl?: string
  }

  const [overrideInput, setOverrideInput] = useState<string>(settingsObj.apiUrl ?? '')
  const [activeUrl, setActiveUrl] = useState<string>(() => getApiUrl())
  const [healthState, setHealthState] = useState<'idle' | 'busy' | 'ok' | 'warn' | 'fail'>('idle')
  const [healthMessage, setHealthMessage] = useState<string>('')

  const voiceEnabled = settingsObj.voice ?? true
  const includePrices = settingsObj.includePrices ?? true
  const includePhotos = settingsObj.includePhotos ?? true
  const includeWhatsapp = settingsObj.includeWhatsapp ?? true

  function applyServerUrl(raw: string) {
    const trimmed = raw.trim().replace(/\/+$/, '')
    ;(setApiUrlOverride as (u: string) => void)(trimmed)
    ;(updateSettings as (p: Record<string, unknown>) => void)({ apiUrl: trimmed })
    setOverrideInput(trimmed)
    setActiveUrl(getApiUrl())
    setHealthState('idle')
  }

  function handleResetServer() {
    ;(haptic as (t?: string) => void)('light')
    ;(setApiUrlOverride as (u: string) => void)('')
    ;(updateSettings as (p: Record<string, unknown>) => void)({ apiUrl: '' })
    setOverrideInput('')
    setActiveUrl(getApiUrl())
    setHealthState('idle')
  }

  async function handleTestConnection() {
    if (overrideInput.trim() !== (settingsObj.apiUrl ?? '').trim()) {
      applyServerUrl(overrideInput)
    }
    setHealthState('busy')
    setHealthMessage('')
    try {
      const apiCalls = api as unknown as {
        healthCheck?: () => Promise<HealthResult>
        health?: () => Promise<HealthResult>
      }
      const h = apiCalls.healthCheck
        ? await apiCalls.healthCheck()
        : await apiCalls.health!()
      setActiveUrl(getApiUrl())
      const geminiReady =
        h.gemini_ready !== false && h.gemini_key_loaded !== false
      if (geminiReady) {
        setHealthState('ok')
        setHealthMessage(c.connectedReady(h.gemini_model || 'ADC'))
      } else {
        setHealthState('warn')
        setHealthMessage(c.connectedNoGemini)
      }
      ;(haptic as (t?: string) => void)('success')
    } catch (e) {
      setActiveUrl(getApiUrl())
      setHealthState('fail')
      setHealthMessage((e as Error).message || 'Error de red')
      ;(haptic as (t?: string) => void)('error')
    }
  }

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
        <Text style={styles.title}>{c.title}</Text>

        {/* Language & Voiceover Card */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.appSection}</Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.languageLabel}</Text>
            <View style={styles.langSegmented}>
              {LANGUAGES.map((code) => {
                const active = lang === code
                return (
                  <Pressable
                    key={code}
                    onPress={() => {
                      ;(haptic as (t?: string) => void)('light')
                      setLang(code)
                    }}
                    style={[styles.langBtn, active && styles.langBtnActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.langBtnText, active && styles.langBtnTextActive]}>
                      {code.toUpperCase()}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchTextWrap}>
              <Text style={styles.switchTitle}>{c.voiceLabel}</Text>
              <Text style={styles.switchHelp}>{c.voiceHelp}</Text>
            </View>
            <Switch
              value={voiceEnabled}
              onValueChange={(val) => {
                if (!val) stopVoice()
                updateSettings({ voice: val })
              }}
              trackColor={{ false: '#D2D3D6', true: COLORS.dark }}
              thumbColor={voiceEnabled ? COLORS.yellow : '#FFFFFF'}
            />
          </View>
        </View>

        {/* Mechanic & Reception Email Card */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.workshopSection}</Text>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.mechanicLabel}</Text>
            <TextInput
              value={settingsObj.mechanic ?? ''}
              onChangeText={(v) => updateSettings({ mechanic: v })}
              placeholder={c.mechanicPlaceholder}
              placeholderTextColor={COLORS.muted}
              style={styles.input}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.receptionEmailLabel}</Text>
            <TextInput
              value={settingsObj.receptionEmail ?? ''}
              onChangeText={(v) => updateSettings({ receptionEmail: v })}
              placeholder={c.receptionEmailPlaceholder}
              placeholderTextColor={COLORS.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
          </View>
        </View>

        {/* Default Report Switches */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.reportDefaultsSection}</Text>

          <View style={[styles.switchRow, styles.divider]}>
            <Text style={styles.switchTitle}>{c.includePrices}</Text>
            <Switch
              value={includePrices}
              onValueChange={(v) => updateSettings({ includePrices: v })}
              trackColor={{ false: '#D2D3D6', true: COLORS.dark }}
              thumbColor={includePrices ? COLORS.yellow : '#FFFFFF'}
            />
          </View>

          <View style={[styles.switchRow, styles.divider]}>
            <Text style={styles.switchTitle}>{c.includePhotos}</Text>
            <Switch
              value={includePhotos}
              onValueChange={(v) => updateSettings({ includePhotos: v })}
              trackColor={{ false: '#D2D3D6', true: COLORS.dark }}
              thumbColor={includePhotos ? COLORS.yellow : '#FFFFFF'}
            />
          </View>

          <View style={styles.switchRow}>
            <Text style={styles.switchTitle}>{c.includeWhatsapp}</Text>
            <Switch
              value={includeWhatsapp}
              onValueChange={(v) => updateSettings({ includeWhatsapp: v })}
              trackColor={{ false: '#D2D3D6', true: COLORS.dark }}
              thumbColor={includeWhatsapp ? COLORS.yellow : '#FFFFFF'}
            />
          </View>
        </View>

        {/* Backend / Mac Connection Card */}
        <View style={styles.card}>
          <Text style={styles.sectionUpper}>{c.serverSection}</Text>

          <View style={styles.activeServerBox}>
            <View style={styles.activeServerTop}>
              <Ionicons name="server-outline" size={16} color={COLORS.dark} />
              <Text style={styles.activeServerLabel}>{c.activeServerLabel}</Text>
            </View>
            <Text style={styles.activeServerUrl} selectable>
              {activeUrl}
            </Text>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>{c.overrideLabel}</Text>
            <View style={styles.overrideRow}>
              <TextInput
                value={overrideInput}
                onChangeText={setOverrideInput}
                onSubmitEditing={() => applyServerUrl(overrideInput)}
                placeholder={c.overridePlaceholder}
                placeholderTextColor={COLORS.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={[styles.input, styles.overrideInput]}
              />
              <Pressable
                onPress={() => {
                  ;(haptic as (t?: string) => void)('light')
                  applyServerUrl(overrideInput)
                }}
                style={({ pressed }) => [styles.saveUrlBtn, pressed && styles.pressed]}
              >
                <Text style={styles.saveUrlBtnText}>{c.applyOverride}</Text>
              </Pressable>
            </View>
          </View>

          {(overrideInput.trim().length > 0 || (settingsObj.apiUrl ?? '').trim().length > 0) && (
            <Pressable onPress={handleResetServer} style={styles.resetLinkBtn}>
              <Ionicons name="refresh-circle-outline" size={16} color={COLORS.dark} />
              <Text style={styles.resetLinkText}>{c.resetAuto}</Text>
            </Pressable>
          )}

          <Pressable
            onPress={() => void handleTestConnection()}
            disabled={healthState === 'busy'}
            style={({ pressed }) => [
              styles.testBtn,
              healthState === 'busy' && styles.disabledBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button"
          >
            {healthState === 'busy' ? (
              <ActivityIndicator size="small" color={COLORS.dark} />
            ) : (
              <Ionicons name="pulse" size={19} color={COLORS.dark} />
            )}
            <Text style={styles.testBtnText}>
              {healthState === 'busy' ? c.testing : c.testConnection}
            </Text>
          </Pressable>

          {(healthState === 'ok' || healthState === 'warn' || healthState === 'fail') && (
            <View
              style={[
                styles.healthResultBox,
                healthState === 'ok'
                  ? styles.healthOk
                  : healthState === 'warn'
                    ? styles.healthWarn
                    : styles.healthFail,
              ]}
            >
              <Ionicons
                name={
                  healthState === 'ok'
                    ? 'checkmark-circle'
                    : healthState === 'warn'
                      ? 'warning'
                      : 'close-circle'
                }
                size={19}
                color={
                  healthState === 'ok'
                    ? COLORS.okFg
                    : healthState === 'warn'
                      ? COLORS.warnFg
                      : COLORS.dangerFg
                }
              />
              <Text
                style={[
                  styles.healthResultText,
                  {
                    color:
                      healthState === 'ok'
                        ? COLORS.okFg
                        : healthState === 'warn'
                          ? COLORS.warnFg
                          : COLORS.dangerFg,
                  },
                ]}
              >
                {healthMessage}
              </Text>
            </View>
          )}
        </View>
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
    paddingBottom: 38,
    gap: 14,
  },
  title: {
    color: COLORS.dark,
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 15,
    gap: 12,
  },
  sectionUpper: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  langSegmented: {
    flexDirection: 'row',
    backgroundColor: '#ECECEE',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  langBtn: {
    flex: 1,
    height: 42,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBtnActive: {
    backgroundColor: COLORS.dark,
  },
  langBtnText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '800',
  },
  langBtnTextActive: {
    color: COLORS.yellow,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 4,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#EDEDEA',
    paddingBottom: 10,
  },
  switchTextWrap: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '700',
  },
  switchHelp: {
    color: COLORS.muted,
    fontSize: 12,
  },
  input: {
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    fontSize: 15,
    color: COLORS.dark,
  },
  activeServerBox: {
    backgroundColor: '#F5F5F2',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 4,
  },
  activeServerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeServerLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '700',
  },
  activeServerUrl: {
    color: COLORS.dark,
    fontSize: 14,
    fontWeight: '800',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  overrideRow: {
    flexDirection: 'row',
    gap: 8,
  },
  overrideInput: {
    flex: 1,
  },
  saveUrlBtn: {
    backgroundColor: COLORS.dark,
    borderRadius: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveUrlBtnText: {
    color: COLORS.yellow,
    fontSize: 13,
    fontWeight: '800',
  },
  resetLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  resetLinkText: {
    color: COLORS.dark,
    fontSize: 13,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  testBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.yellow,
    borderRadius: 14,
    height: 50,
  },
  testBtnText: {
    color: COLORS.dark,
    fontSize: 15,
    fontWeight: '900',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  healthResultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    padding: 12,
  },
  healthOk: {
    backgroundColor: COLORS.okBg,
  },
  healthWarn: {
    backgroundColor: COLORS.warnBg,
  },
  healthFail: {
    backgroundColor: COLORS.dangerBg,
  },
  healthResultText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.8,
  },
})
