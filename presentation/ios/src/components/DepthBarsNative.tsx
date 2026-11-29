import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { COLORS, depthStatus, formatMm } from '../theme'

export interface DepthBarsNativeProps {
  inner: number | null
  center?: number | null
  outer: number | null
}

const DEPTH_NEW_MM = 8.0
const LEGAL_MM = 1.6
const BAR_TRACK_HEIGHT = 116

const SCALE_SEGMENTS = [
  { from: 0, to: 1.6, color: COLORS.dangerSolid },
  { from: 1.6, to: 3.0, color: '#E8590C' },
  { from: 3.0, to: 4.0, color: COLORS.warnSolid },
  { from: 4.0, to: DEPTH_NEW_MM, color: COLORS.okSolid },
] as const

const STATUS_STYLE: Record<
  ReturnType<typeof depthStatus>,
  { fill: string; bg: string; fg: string; label: string }
> = {
  illegal: {
    fill: COLORS.dangerSolid,
    bg: COLORS.dangerBg,
    fg: COLORS.dangerFg,
    label: 'Ilegal (<1,6 mm)',
  },
  replace: {
    fill: '#E8590C',
    bg: COLORS.replaceBg,
    fg: COLORS.replaceFg,
    label: 'Cambiar (<3 mm)',
  },
  watch: {
    fill: COLORS.warnSolid,
    bg: COLORS.warnBg,
    fg: COLORS.warnFg,
    label: 'Vigilar (<4 mm)',
  },
  ok: {
    fill: COLORS.okSolid,
    bg: COLORS.okBg,
    fg: COLORS.okFg,
    label: 'Correcto',
  },
  none: {
    fill: COLORS.borderStrong,
    bg: '#EDEDEA',
    fg: COLORS.muted,
    label: 'Sin medir',
  },
}

export function DepthBarsNative({ inner, center = null, outer }: DepthBarsNativeProps) {
  const zones =
    center !== null && center !== undefined
      ? [
          { key: 'inner', label: 'Interior', val: inner },
          { key: 'center', label: 'Centro', val: center },
          { key: 'outer', label: 'Exterior', val: outer },
        ]
      : [
          { key: 'inner', label: 'Interior', val: inner },
          { key: 'outer', label: 'Exterior', val: outer },
        ]

  const validNums = zones
    .map((z) => z.val)
    .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
  const minVal = validNums.length ? Math.min(...validNums) : null
  const minChip = STATUS_STYLE[depthStatus(minVal)]
  const legalOffsetBottom = Math.round((LEGAL_MM / DEPTH_NEW_MM) * BAR_TRACK_HEIGHT)

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.headerTitle}>PROFUNDIDAD DEL DIBUJO</Text>
        <View style={[styles.statusBadge, { backgroundColor: minChip.bg }]}>
          <Text style={[styles.statusBadgeText, { color: minChip.fg }]}>{minChip.label}</Text>
        </View>
      </View>

      {/* Proportional 2-col (Interior | Exterior) or 3-col Bar Area with 1,6 mm Legal Marker */}
      <View style={styles.chartWrap}>
        <View style={styles.columnsRow}>
          {zones.map((z) => {
            const st = STATUS_STYLE[depthStatus(z.val)]
            const barH =
              z.val === null || Number.isNaN(z.val)
                ? 6
                : Math.max(
                    6,
                    Math.min(
                      BAR_TRACK_HEIGHT,
                      Math.round((Math.max(0, z.val) / DEPTH_NEW_MM) * BAR_TRACK_HEIGHT),
                    ),
                  )
            return (
              <View key={z.key} style={styles.column}>
                <Text style={styles.valueText}>
                  {formatMm(z.val)}
                  {z.val !== null ? <Text style={styles.valueUnit}> mm</Text> : null}
                </Text>
                <View style={styles.barTrack}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        height: barH,
                        backgroundColor: st.fill,
                      },
                    ]}
                  />
                  {/* 1,6 mm Legal Minimum Line */}
                  <View
                    pointerEvents="none"
                    style={[styles.legalLine, { bottom: legalOffsetBottom }]}
                  />
                </View>
                <Text style={styles.zoneLabel}>{z.label}</Text>
              </View>
            )
          })}
        </View>

        <View style={styles.legalLegendRow}>
          <View style={styles.legalDot} />
          <Text style={styles.legalLegendText}>Mínimo legal UE: 1,6 mm</Text>
        </View>
      </View>

      {/* Rodi Reference Scale Strip */}
      <View style={styles.scaleWrap}>
        <View style={styles.scaleBar}>
          {SCALE_SEGMENTS.map((seg) => (
            <View
              key={seg.from}
              style={{
                flex: seg.to - seg.from,
                backgroundColor: seg.color,
              }}
            />
          ))}
        </View>
        {minVal !== null ? (
          <View
            pointerEvents="none"
            style={[
              styles.scaleMarker,
              {
                left: `${Math.min(99, Math.max(1, (minVal / DEPTH_NEW_MM) * 100))}%`,
              },
            ]}
          />
        ) : null}
        <View style={styles.scaleTicks}>
          <Text style={styles.tickText}>0</Text>
          <Text style={[styles.tickText, { color: COLORS.dangerFg, fontWeight: '800' }]}>
            1,6 mm
          </Text>
          <Text style={styles.tickText}>3</Text>
          <Text style={styles.tickText}>4</Text>
          <Text style={styles.tickText}>8 mm · nuevo</Text>
        </View>
      </View>
    </View>
  )
}

export default DepthBarsNative

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 16,
    gap: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitle: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '800',
  },
  chartWrap: {
    gap: 8,
  },
  columnsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  column: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  valueText: {
    color: COLORS.dark,
    fontSize: 19,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  valueUnit: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.muted,
  },
  barTrack: {
    width: '100%',
    height: BAR_TRACK_HEIGHT,
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    position: 'relative',
  },
  barFill: {
    width: '100%',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  legalLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: COLORS.dangerSolid,
  },
  zoneLabel: {
    color: COLORS.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  legalLegendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 5,
  },
  legalDot: {
    width: 10,
    height: 2,
    backgroundColor: COLORS.dangerSolid,
  },
  legalLegendText: {
    color: COLORS.dangerFg,
    fontSize: 11,
    fontWeight: '700',
  },
  scaleWrap: {
    position: 'relative',
    gap: 5,
  },
  scaleBar: {
    height: 10,
    borderRadius: 5,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  scaleMarker: {
    position: 'absolute',
    top: -3,
    width: 4,
    height: 16,
    marginLeft: -2,
    borderRadius: 2,
    backgroundColor: COLORS.dark,
  },
  scaleTicks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tickText: {
    color: COLORS.muted,
    fontSize: 11,
    fontWeight: '600',
  },
})
