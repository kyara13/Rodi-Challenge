import React, { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { COLORS } from './src/theme'
import type { Lang } from './src/types'
import { haptic } from './src/voice'
import {
  POSITIONS,
  ScanProvider,
  groovesDone,
  sidewallDone,
  tireDone,
  useScan,
} from './src/store'

import HomeScreen from './src/screens/HomeScreen'
import PlateScreen from './src/screens/PlateScreen'
import TiresScreen from './src/screens/TiresScreen'
import TireScanScreen from './src/screens/TireScanScreen'
import Video360Screen from './src/screens/Video360Screen'
import SummaryScreen from './src/screens/SummaryScreen'
import SendScreen from './src/screens/SendScreen'
import HistoryScreen from './src/screens/HistoryScreen'
import SettingsScreen from './src/screens/SettingsScreen'

const LANGUAGES: Lang[] = ['es', 'ca', 'en', 'fr', 'pt']

const TAB_LABELS: Record<Lang, { home: string; scan: string; history: string; settings: string }> =
  {
    es: { home: 'Inicio', scan: 'Escanear', history: 'Historial', settings: 'Ajustes' },
    ca: { home: 'Inici', scan: 'Escanejar', history: 'Historial', settings: 'Ajustos' },
    en: { home: 'Home', scan: 'Scan', history: 'History', settings: 'Settings' },
    fr: { home: 'Accueil', scan: 'Scanner', history: 'Historique', settings: 'Réglages' },
    pt: { home: 'Início', scan: 'Digitalizar', history: 'Histórico', settings: 'Definições' },
  }

function AppShell() {
  const insets = useSafeAreaInsets()
  const scan = useScan()
  const { route, navigate, draft, setLang } = scan
  const lang: Lang = (scan as { lang?: Lang }).lang ?? draft.language ?? 'es'
  const tabs = TAB_LABELS[lang] ?? TAB_LABELS.es

  const [langPickerOpen, setLangPickerOpen] = useState(false)

  const isScanRoute =
    route.name === 'plate' ||
    route.name === 'tires' ||
    route.name === 'tireScan' ||
    route.name === 'video' ||
    route.name === 'summary' ||
    route.name === 'send'

  function handleScanTabPress() {
    ;(haptic as (t?: string) => void)('light')
    if (isScanRoute) return
    const anyWheel = POSITIONS.some(
      (p) =>
        sidewallDone(draft.tires[p]) ||
        groovesDone(draft.tires[p]) ||
        tireDone(draft.tires[p]),
    )
    if (draft.kind === 'exit' && draft.plate.trim().length > 0) {
      navigate({ name: 'video' })
    } else if (draft.plate.trim().length > 0 || anyWheel) {
      navigate({ name: 'tires' })
    } else {
      navigate({ name: 'plate' })
    }
  }

  function renderCurrentScreen() {
    switch (route.name) {
      case 'home':
        return <HomeScreen />
      case 'plate':
        return <PlateScreen />
      case 'tires':
        return <TiresScreen />
      case 'tireScan':
        return <TireScanScreen key={route.position} position={route.position} />
      case 'video':
        return <Video360Screen />
      case 'summary':
        return <SummaryScreen />
      case 'send':
        return <SendScreen />
      case 'history':
        return <HistoryScreen />
      case 'settings':
        return <SettingsScreen />
      default:
        return <HomeScreen />
    }
  }

  return (
    <View style={styles.root}>
      {/* Compact Rodi Vision Dark Header */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) }]}>
        <View style={styles.topBarRow}>
          <Pressable
            onPress={() => {
              ;(haptic as (t?: string) => void)('light')
              navigate({ name: 'home' })
            }}
            style={styles.brandRow}
            accessibilityRole="button"
          >
            <Text style={styles.brandRodi}>RODI</Text>
            <Text style={styles.brandVision}>VISION</Text>
            {isScanRoute && draft.plate.trim().length > 0 && (
              <View style={styles.headerPlatePill}>
                <Text style={styles.headerPlateText}>{draft.plate.trim()}</Text>
              </View>
            )}
          </Pressable>

          <Pressable
            onPress={() => {
              ;(haptic as (t?: string) => void)('light')
              setLangPickerOpen((v) => !v)
            }}
            style={({ pressed }) => [styles.langPill, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Ionicons name="globe-outline" size={14} color={COLORS.yellow} />
            <Text style={styles.langPillText}>{lang.toUpperCase()}</Text>
            <Ionicons
              name={langPickerOpen ? 'chevron-up' : 'chevron-down'}
              size={12}
              color="#FFFFFF"
            />
          </Pressable>
        </View>

        {langPickerOpen && (
          <View style={styles.langQuickRow}>
            {LANGUAGES.map((code) => {
              const active = code === lang
              return (
                <Pressable
                  key={code}
                  onPress={() => {
                    ;(haptic as (t?: string) => void)('light')
                    setLang(code)
                    setLangPickerOpen(false)
                  }}
                  style={[styles.langQuickItem, active && styles.langQuickItemActive]}
                >
                  <Text
                    style={[
                      styles.langQuickItemText,
                      active && styles.langQuickItemTextActive,
                    ]}
                  >
                    {code.toUpperCase()}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        )}
      </View>

      {/* Active Screen Viewport */}
      <View style={styles.viewport}>{renderCurrentScreen()}</View>

      {/* Native iOS Bottom Tab Bar */}
      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <Pressable
          onPress={() => {
            ;(haptic as (t?: string) => void)('light')
            navigate({ name: 'home' })
          }}
          style={styles.tabItem}
          accessibilityRole="tab"
          accessibilityState={{ selected: route.name === 'home' }}
        >
          <View style={[styles.tabIconPill, route.name === 'home' && styles.tabIconPillActive]}>
            <Ionicons
              name={route.name === 'home' ? 'home' : 'home-outline'}
              size={21}
              color={route.name === 'home' ? COLORS.dark : COLORS.muted}
            />
          </View>
          <Text style={[styles.tabLabel, route.name === 'home' && styles.tabLabelActive]}>
            {tabs.home}
          </Text>
        </Pressable>

        <Pressable
          onPress={handleScanTabPress}
          style={styles.tabItem}
          accessibilityRole="tab"
          accessibilityState={{ selected: isScanRoute }}
        >
          <View style={[styles.tabIconPill, isScanRoute && styles.tabIconPillActive]}>
            <Ionicons
              name={isScanRoute ? 'camera' : 'camera-outline'}
              size={22}
              color={isScanRoute ? COLORS.dark : COLORS.muted}
            />
          </View>
          <Text style={[styles.tabLabel, isScanRoute && styles.tabLabelActive]}>
            {tabs.scan}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            ;(haptic as (t?: string) => void)('light')
            navigate({ name: 'history' })
          }}
          style={styles.tabItem}
          accessibilityRole="tab"
          accessibilityState={{ selected: route.name === 'history' }}
        >
          <View
            style={[styles.tabIconPill, route.name === 'history' && styles.tabIconPillActive]}
          >
            <Ionicons
              name={route.name === 'history' ? 'time' : 'time-outline'}
              size={22}
              color={route.name === 'history' ? COLORS.dark : COLORS.muted}
            />
          </View>
          <Text style={[styles.tabLabel, route.name === 'history' && styles.tabLabelActive]}>
            {tabs.history}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => {
            ;(haptic as (t?: string) => void)('light')
            navigate({ name: 'settings' })
          }}
          style={styles.tabItem}
          accessibilityRole="tab"
          accessibilityState={{ selected: route.name === 'settings' }}
        >
          <View
            style={[styles.tabIconPill, route.name === 'settings' && styles.tabIconPillActive]}
          >
            <Ionicons
              name={route.name === 'settings' ? 'settings' : 'settings-outline'}
              size={21}
              color={route.name === 'settings' ? COLORS.dark : COLORS.muted}
            />
          </View>
          <Text style={[styles.tabLabel, route.name === 'settings' && styles.tabLabelActive]}>
            {tabs.settings}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ScanProvider>
        <StatusBar style="light" />
        <AppShell />
      </ScanProvider>
    </SafeAreaProvider>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  topBar: {
    backgroundColor: COLORS.dark,
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 8,
  },
  topBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 34,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  brandRodi: {
    color: COLORS.yellow,
    fontSize: 19,
    fontWeight: '900',
    letterSpacing: 1.1,
  },
  brandVision: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  headerPlatePill: {
    marginLeft: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: 'rgba(246,208,0,0.45)',
  },
  headerPlateText: {
    color: COLORS.yellow,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.header,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  langPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  langQuickRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.header,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  langQuickItem: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  langQuickItemActive: {
    backgroundColor: COLORS.yellow,
  },
  langQuickItemText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  langQuickItemTextActive: {
    color: COLORS.dark,
  },
  viewport: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 6,
    paddingHorizontal: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabIconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  tabIconPillActive: {
    backgroundColor: COLORS.yellow,
  },
  tabLabel: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '700',
  },
  tabLabelActive: {
    color: COLORS.dark,
    fontWeight: '900',
  },
  pressed: {
    opacity: 0.8,
  },
})
