// Model Benchmark: how fast the models the app uses run on this device.
// Device → models on this device (check to pick) → run / stop → results
// (copy / clear). Same layout as Ember's AiBenchmark. Long-press the title to
// open the Benchmark Lab (research benches).

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import * as Clipboard from 'expo-clipboard'
import * as Device from 'expo-device'
import { colors, fontSize, getThemeColors } from '../../theme'
import { useTheme } from '../../contexts/ThemeContext'
import { useAi } from '../../contexts/AiContext'
import {
  KIND_LABELS,
  listInstalledModels,
  loadBenchmarkResults,
  saveBenchmarkResults,
  useModelBenchmark,
} from '../../ai/benchmark'
import {
  benchmarkReportText,
  benchmarkScore,
  benchmarkTier,
  resultLines,
} from '../../ai/benchmarkScore'
import { showToast, showErrorToast } from '../../utils/showToast'

const TIER_COLORS = {
  snappy: '#00aa00',
  good: '#00aa00',
  slow: '#cc8400',
  poor: colors.redSecondary,
  unknown: colors.gray,
}

function fmtSize(bytes) {
  if (!bytes) return ''
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(2)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`
}

export default function Benchmark() {
  const navigation = useNavigation()
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const { settings, getModelSize } = useAi()
  const { phase, runOne, restoreSelection, stop } = useModelBenchmark()

  const [installed, setInstalled] = useState([])
  const [checked, setChecked] = useState(new Set())
  const [results, setResults] = useState({})
  const [running, setRunning] = useState(false)
  const cancelledRef = useRef(false)

  const device = useMemo(() => ({
    model: Device.modelName ?? 'unknown',
    os: `${Device.osName ?? ''} ${Device.osVersion ?? ''}`.trim() || 'unknown',
    ram: Device.totalMemory ? `${(Device.totalMemory / 1024 ** 3).toFixed(1)} GB` : 'unknown',
  }), [])

  const downloadedKey = (settings.downloadedModelIds ?? []).join(',')
  useEffect(() => {
    let alive = true
    listInstalledModels(settings, getModelSize).then((rows) => {
      if (alive) setInstalled(rows)
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [downloadedKey, getModelSize])

  useEffect(() => {
    loadBenchmarkResults().then(setResults)
  }, [])

  // Leaving the screen stops a run
  useEffect(() => () => {
    cancelledRef.current = true
    stop()
  }, [stop])

  const toggle = (id) => {
    if (running) return
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const runAll = useCallback(async () => {
    const targets = installed.filter((m) => checked.has(m.id))
    if (targets.length === 0) return
    cancelledRef.current = false
    setRunning(true)
    const selectedBefore = settings.selectedModelId
    let next = { ...results }
    try {
      // One at a time: two models at once do not fit in memory
      for (const row of targets) {
        if (cancelledRef.current) break
        const result = await runOne(row)
        next = { ...next, [row.id]: result }
        setResults(next)
        saveBenchmarkResults(next)
        console.log(`[benchmark] ${row.name}: ${benchmarkScore(result)}\n${resultLines(result).join('\n')}`)
        if (result.stopped) break
      }
    } finally {
      await restoreSelection(selectedBefore)
      setRunning(false)
    }
  }, [installed, checked, results, runOne, restoreSelection, settings.selectedModelId])

  const onStop = () => {
    cancelledRef.current = true
    stop()
  }

  const resultRows = installed.filter((m) => results[m.id])

  const copyAll = async () => {
    const text = benchmarkReportText(
      `${device.model} / ${device.os} / RAM ${device.ram}`,
      resultRows.map((m) => ({
        name: m.name,
        score: benchmarkScore(results[m.id]),
        lines: resultLines(results[m.id]),
      })),
    )
    try {
      await Clipboard.setStringAsync(text)
      showToast({ title: 'Copied', body: 'Benchmark results copied' })
    } catch (e) {
      showErrorToast({ title: 'Copy failed', body: e?.message ?? 'Unknown error' })
    }
  }

  const clearAll = () => {
    setResults({})
    saveBenchmarkResults({})
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]} edges={['top', 'right', 'left']}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity
          style={styles.headerSide}
          onPress={() => navigation.goBack()}
          disabled={running}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.backText, { color: running ? theme.textMuted : colors.primary }]}>← Back</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onLongPress={() => !running && navigation.navigate('BenchmarkLab')}
          delayLongPress={800}
          activeOpacity={1}
          accessibilityHint="Long press to open the Benchmark Lab"
        >
          <Text style={[styles.title, { color: theme.text }]}>Model Benchmark</Text>
        </TouchableOpacity>
        <View style={styles.headerSide} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Device</Text>
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {[['Model', device.model], ['OS', device.os], ['RAM', device.ram]].map(([label, value]) => (
            <View key={label} style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: theme.textMuted }]}>{label}</Text>
              <Text style={[styles.infoValue, { color: theme.text }]}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.sectionRow}>
          <Text style={[styles.sectionTitle, styles.sectionInline, { color: theme.textMuted }]}>
            Models on this device
          </Text>
          {installed.length > 0 && !running && (
            <>
              <TouchableOpacity onPress={() => setChecked(new Set(installed.map((m) => m.id)))} hitSlop={8}>
                <Text style={[styles.action, { color: colors.primary }]}>All</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setChecked(new Set())} hitSlop={8}>
                <Text style={[styles.action, { color: theme.textMuted }]}>Clear</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
        <View style={[styles.card, { backgroundColor: theme.card }]}>
          {installed.length === 0 && (
            <Text style={[styles.hint, { color: theme.textMuted }]}>
              Download a model in AI Settings to measure it here.
            </Text>
          )}
          {installed.map((row) => {
            const on = checked.has(row.id)
            return (
              <TouchableOpacity
                key={row.id}
                style={styles.checkRow}
                onPress={() => toggle(row.id)}
                disabled={running}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on, disabled: running }}
              >
                <View style={[styles.check, { borderColor: on ? colors.primary : colors.gray }, on && { backgroundColor: colors.primary }]}>
                  {on && <Text style={styles.checkmark}>✓</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.modelName, { color: theme.text }]}>{row.name}</Text>
                  <Text style={[styles.modelNote, { color: theme.textMuted }]}>
                    {KIND_LABELS[row.kind]}{row.sizeBytes ? ` · ${fmtSize(row.sizeBytes)}` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            )
          })}
          {installed.length > 0 && (
            <TouchableOpacity
              style={[
                styles.runButton,
                { backgroundColor: running ? colors.redSecondary : colors.primary },
                !running && checked.size === 0 && { opacity: 0.4 },
              ]}
              onPress={running ? onStop : runAll}
              disabled={!running && checked.size === 0}
            >
              <Text style={styles.runButtonText}>
                {running ? 'Stop' : `Measure ${checked.size} model${checked.size === 1 ? '' : 's'}`}
              </Text>
            </TouchableOpacity>
          )}
          {running && !!phase && <Text style={[styles.hint, { color: theme.text }]}>{phase}</Text>}
          <Text style={[styles.hint, { color: theme.textMuted }]}>
            Models run one at a time. The device gets warm while measuring. Simulator numbers say nothing about a real device.
          </Text>
        </View>

        {resultRows.length > 0 && (
          <>
            <View style={styles.sectionRow}>
              <Text style={[styles.sectionTitle, styles.sectionInline, { color: theme.textMuted }]}>Results</Text>
              <TouchableOpacity onPress={copyAll} hitSlop={8}>
                <Text style={[styles.action, { color: colors.primary }]}>Copy</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={clearAll} disabled={running} hitSlop={8}>
                <Text style={[styles.action, { color: colors.redSecondary }]}>Clear</Text>
              </TouchableOpacity>
            </View>
            <Text style={[styles.scoreHint, { color: theme.textMuted }]}>
              Speed score (0–100). Lighter models score higher, so compare a model with itself, not with other models.
            </Text>
            {resultRows.map((row) => {
              const r = results[row.id]
              const score = benchmarkScore(r)
              const tier = benchmarkTier(score)
              const tierColor = TIER_COLORS[tier.tier] ?? TIER_COLORS.unknown
              const sample = r.generation?.sample || r.translation?.sample
              return (
                <View key={row.id} style={[styles.card, styles.resultCard, { backgroundColor: theme.card }]}>
                  <View style={styles.scoreRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modelName, { color: theme.text }]}>{row.name}</Text>
                      <Text style={[styles.modelNote, { color: theme.textMuted }]}>{KIND_LABELS[row.kind]}</Text>
                    </View>
                    {score !== null && (
                      <View style={styles.scoreBox}>
                        <Text style={[styles.scoreValue, { color: colors.primary }]}>{score}</Text>
                        <Text style={[styles.tierLabel, { color: tierColor }]}>{tier.label}</Text>
                      </View>
                    )}
                  </View>
                  {resultLines(r).map((line) => (
                    <Text key={line} selectable style={[styles.resultLine, { color: theme.textSecondary ?? theme.text }]}>
                      {line}
                    </Text>
                  ))}
                  {!!sample && (
                    <Text selectable numberOfLines={3} style={[styles.sample, { color: theme.textMuted }]}>
                      {sample}
                    </Text>
                  )}
                </View>
              )
            })}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  headerSide: { width: 70 },
  backText: { fontSize: fontSize.middle, fontWeight: '600' },
  title: { fontSize: fontSize.large, fontWeight: 'bold' },
  content: { padding: 16, paddingBottom: 80 },
  sectionTitle: {
    fontSize: fontSize.small,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 16,
    marginBottom: 8,
  },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  sectionInline: { flex: 1 },
  action: { fontSize: fontSize.small, fontWeight: '600', marginTop: 8 },
  card: { borderRadius: 12, padding: 16, gap: 12 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between' },
  infoLabel: { fontSize: fontSize.small },
  infoValue: { fontSize: fontSize.small, fontWeight: '500' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  check: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkmark: { color: colors.white, fontSize: 13, fontWeight: '700' },
  modelName: { fontSize: fontSize.middle, fontWeight: '600' },
  modelNote: { fontSize: fontSize.small, marginTop: 2 },
  runButton: { alignItems: 'center', borderRadius: 8, paddingVertical: 12 },
  runButtonText: { color: colors.white, fontSize: fontSize.middle, fontWeight: '600' },
  hint: { fontSize: fontSize.small, lineHeight: 18 },
  scoreHint: { fontSize: fontSize.small, marginBottom: 8, lineHeight: 18 },
  resultCard: { marginBottom: 12, gap: 4 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  scoreBox: { alignItems: 'flex-end' },
  scoreValue: { fontSize: 30, fontWeight: '700' },
  tierLabel: { fontSize: fontSize.small, fontWeight: '600' },
  resultLine: { fontSize: fontSize.small, lineHeight: 18 },
  sample: { fontSize: fontSize.small, marginTop: 6, fontStyle: 'italic' },
})
