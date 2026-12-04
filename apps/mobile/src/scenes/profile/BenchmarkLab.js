import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  StatusBar,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
  ScrollView,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import * as Device from 'expo-device'
import * as Clipboard from 'expo-clipboard'
import { colors, fontSize, getThemeColors } from '../../theme'
import { useTheme } from '../../contexts/ThemeContext'
import { useAi } from '../../contexts/AiContext'
import {
  ALL_BENCHMARK_MODELS,
  evaluateResult,
  getBenchmarkModelById,
  BENCH_TESTS,
  judgeSetsOf,
  mergeGenerationResult,
  promptsByTest,
  summarizeJudgeItems,
  useBenchmarkRunner,
} from '../../ai/lab/labBenchmark'
import {
  getAllBenchmarkResults,
  saveBenchmarkResult,
  clearBenchmarkResults,
} from '../../ai/lab/labStorage'
import { showToast, showErrorToast } from '../../utils/showToast'
import {
  BENCH_ONLY_LLAMA_MODELS,
  canRunOnDevice,
  getModelStatus as getLlamaModelStatus,
  downloadModel as downloadLlamaModel,
  deleteModel as deleteLlamaModel,
} from '../../ai/llama'

// SemIf judge の bench は llama.rn 0.13.0-rc.8 で completion 中にネイティブ
// クラッシュした (iPhone 13 mini, 2026-10-28) ので一度隠した。0.13.0-rc.13 に
// 上げて再び出す (docs/llama-rn-post-merge-plan.md フェーズ G)。

function fmtMs(ms) {
  if (!ms || ms <= 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

function fmtRate(charsPerSec) {
  if (!charsPerSec || charsPerSec <= 0) return '—'
  const tokensPerSec = charsPerSec / 4
  return `${Math.round(charsPerSec)} ch/s · ~${tokensPerSec.toFixed(1)} tok/s`
}

function fmtBytes(bytes) {
  if (!bytes || bytes <= 0) return '—'
  const GB = 1024 ** 3
  return `${(bytes / GB).toFixed(1)} GB`
}

function fmtP(p) {
  if (!Number.isFinite(p)) return 'n/a'
  return p.toFixed(2)
}

function judgeItemLine(it) {
  const mark = it.correct ? 'ok ' : 'NG '
  const raw = it.raw ? ` ${JSON.stringify(it.raw)}` : ''
  return `- ${mark}#${it.id} exp ${it.expected ? 'yes' : 'no'} p=${fmtP(it.p)} ${Math.round(it.ms)} ms${it.note ? ` [${it.note}]` : ''}${raw}`
}

function buildJudgeResultBlock(result, name) {
  const lines = []
  const j = result.judge ?? {}
  const verdict = evaluateResult(result, 'judge')
  lines.push(`## ${name} [judge${j.runtime ? `, ${j.runtime}` : ''}${j.decisionType ? ` ${j.decisionType}` : ''}]`)
  lines.push(`Verdict: ${verdict.label} — ${verdict.detail}`)
  lines.push(
    `Cold load: ${result.coldLoadMs > 0 ? fmtMs(result.coldLoadMs) : '(warm)'}`,
  )
  if (j.error) lines.push(`Error: ${j.error}`)
  for (const set of judgeSetsOf(result)) {
    const x = summarizeJudgeItems(set.items)
    lines.push('')
    lines.push(
      `### ${set.label}: ${x.correct}/${x.total} · missed ${x.missed} · false hits ${x.falseHits} · saturated ${x.saturated} · ${Math.round(x.avgMs)} ms/item`,
    )
    for (const it of set.items) lines.push(judgeItemLine(it))
  }
  return lines.join('\n')
}

function buildEmbedResultBlock(result, name) {
  const lines = []
  const e = result.embed ?? {}
  const verdict = evaluateResult(result, 'embed')
  lines.push(`## ${name} [embed]`)
  lines.push(`Verdict: ${verdict.label} — ${verdict.detail}`)
  lines.push(`Cold load: ${result.coldLoadMs > 0 ? fmtMs(result.coldLoadMs) : '(warm)'}`)
  if (e.error) lines.push(`Error: ${e.error}`)
  for (const v of e.variants ?? []) {
    lines.push('')
    lines.push(
      `### ${v.key}: top ${v.k} hits ${v.hits} · related ranks ${v.relatedRanks.join(',')} · score ${v.min.toFixed(3)}–${v.max.toFixed(3)}`,
    )
    lines.push(`top: ${v.top.map((t) => `${t.id}${t.related ? '*' : ''}(${t.score.toFixed(3)})`).join(' ')}`)
    if (v.hubs.length > 0) {
      lines.push(`hubs: ${v.hubs.map((h) => `${h.id}${h.related ? '*' : ''} ${h.count}/${h.of}`).join(' ')}`)
    }
  }
  return lines.join('\n')
}

function fmtDate(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString()
}

const TIER_COLORS = {
  snappy: '#00aa00',
  good: '#00aa00',
  slow: '#cc8400',
  poor: colors.redSecondary,
  unknown: colors.gray,
}

function buildDeviceBlock(deviceInfo) {
  const lines = []
  lines.push(`FeedOwn Benchmark — ${new Date().toLocaleString()}`)
  lines.push(
    `Device: ${deviceInfo.modelName ?? 'unknown'} (${deviceInfo.osName ?? '?'} ${deviceInfo.osVersion ?? '?'})`,
  )
  lines.push(`RAM: ${fmtBytes(deviceInfo.totalMemory)}`)
  return lines.join('\n')
}

// Generation results hold the prompts of every test that was run. The
// verdict and averages use the summary prompts (speed comparison), or the
// digest prompts when only those were run.
function generationView(result) {
  const byTest = promptsByTest(result)
  if (byTest.summary) return { kind: 'summary', prompts: byTest.summary }
  if (byTest.digest) return { kind: 'digest', prompts: byTest.digest }
  return { kind: 'summary', prompts: result.prompts ?? [] }
}

const TEST_LABELS = Object.fromEntries(BENCH_TESTS.map((t) => [t.id, t.label]))

function buildResultBlock(result) {
  const lines = []
  const model = getBenchmarkModelById(result.modelId)
  const name = model?.displayName ?? result.modelId
  const kind = model?.kind ?? 'summary'
  if (kind === 'judge') return buildJudgeResultBlock(result, name)
  if (kind === 'embed') return buildEmbedResultBlock(result, name)
  const view = kind === 'summary' ? generationView(result) : { kind, prompts: result.prompts ?? [] }
  const verdict = evaluateResult({ ...result, prompts: view.prompts }, view.kind)
  const prompts = view.prompts
  const avgRate =
    prompts.length > 0
      ? prompts.reduce((s, p) => s + (p.charsPerSec ?? 0), 0) / prompts.length
      : 0
  const avgTtft =
    prompts.length > 0
      ? prompts.reduce((s, p) => s + (p.ttftMs ?? 0), 0) / prompts.length
      : 0

  lines.push(`## ${name} [${kind}]`)
  lines.push(`Verdict: ${verdict.label} — ${verdict.detail}`)
  lines.push(
    `Cold load: ${result.coldLoadMs > 0 ? fmtMs(result.coldLoadMs) : '(warm)'}`,
  )
  lines.push(`Avg TTFT:  ${fmtMs(avgTtft)}`)
  lines.push(`Avg decode: ${fmtRate(avgRate)}`)
  lines.push('')
  if (result.error) lines.push(`Error: ${result.error}`)
  if (result.topicGroups) {
    lines.push('Topics (d1 2B):')
    for (const g of result.topicGroups) lines.push(`- ${g.label}: ${g.ids.join(', ')}`)
    lines.push('')
  }
  for (const p of result.prompts ?? []) {
    const tokens = p.promptTokens != null ? ` · ${p.promptTokens} prompt tok → ${p.predictedTokens} tok${p.stoppedAtLimit ? ' (hit limit)' : ''}` : ''
    lines.push(
      `- ${p.test && p.test !== 'translation' ? `[${p.test}] ` : ''}${p.label}: TTFT ${fmtMs(p.ttftMs)} · ${fmtRate(p.charsPerSec)} · ${p.chars} chars in ${fmtMs(p.totalMs)}${tokens}`,
    )
    if (p.output != null) {
      if (p.expect) lines.push(`  expected: ${p.expect}`)
      lines.push('```')
      lines.push(p.output)
      lines.push('```')
    }
  }
  return lines.join('\n')
}

function buildClipboardText(deviceInfo, savedResults) {
  const parts = [buildDeviceBlock(deviceInfo), '']
  for (const r of savedResults) {
    parts.push(buildResultBlock(r))
    parts.push('')
  }
  return parts.join('\n')
}

// Lab: the research benches (candidate models, judge sets with every item,
// digest prompts, embedding ranking). Not for users: opened by long-pressing
// the Benchmark screen's title, in every build (device runs use preview
// builds). Results and findings: docs/llama-rn-post-merge-plan.md.
export default function BenchmarkLab() {
  const navigation = useNavigation()
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const { settings: aiSettings } = useAi()
  const { phase, progress, runBenchmark, reset, cancel } = useBenchmarkRunner()

  const [checkedIds, setCheckedIds] = useState([])
  // Tests for the generation models (one row per model; what to run is picked here)
  const [tests, setTests] = useState(['summary'])
  const toggleTest = (id) => {
    setTests((prev) => {
      const next = prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
      return next.length > 0 ? next : prev
    })
  }
  const [savedResults, setSavedResults] = useState({})
  const [outerProgress, setOuterProgress] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  // outer (model) ループ break 用。useState だと closure に古い値が
  // キャプチャされるので ref で持つ。
  const cancelledRef = useRef(false)

  useEffect(() => {
    getAllBenchmarkResults().then(setSavedResults)
  }, [])

  const deviceInfo = useMemo(
    () => ({
      modelName: Device.modelName,
      osName: Device.osName,
      osVersion: Device.osVersion,
      totalMemory: Device.totalMemory,
    }),
    [],
  )

  // bench 専用のモデル (LFM3 / 判定 / 埋め込み) は AI Settings に出さず、
  // この画面から直接 DL する。
  // ディスク上の状態を見るだけで aiSettings には記録しない (bench 専用)。
  const [judgeStatus, setJudgeStatus] = useState({}) // { [id]: { downloaded, bytes } }
  const [judgeDl, setJudgeDl] = useState(null) // { id, percent } | null
  const refreshJudgeStatus = useCallback(async () => {
    const next = {}
    for (const m of BENCH_ONLY_LLAMA_MODELS) {
      next[m.id] = await getLlamaModelStatus(m)
    }
    setJudgeStatus(next)
  }, [])
  useEffect(() => {
    refreshJudgeStatus()
  }, [refreshJudgeStatus])

  const onDownloadJudge = useCallback(
    async (m) => {
      if (judgeDl) return
      const gate = canRunOnDevice(m)
      if (!gate.ok) {
        showErrorToast({ title: 'Not enough RAM', body: gate.reason })
        return
      }
      setJudgeDl({ id: m.id, percent: 0 })
      try {
        await downloadLlamaModel(m, ({ percent }) =>
          setJudgeDl({ id: m.id, percent }),
        )
        showToast({ title: 'Downloaded', body: m.displayName })
      } catch (err) {
        showErrorToast({ title: 'Download failed', body: err?.message ?? 'Unknown error' })
      } finally {
        setJudgeDl(null)
        refreshJudgeStatus()
      }
    },
    [judgeDl, refreshJudgeStatus],
  )

  const onDeleteJudge = useCallback(
    (m) => {
      Alert.alert('Delete model', `Delete ${m.displayName}?`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteLlamaModel(m)
            setCheckedIds((prev) => prev.filter((x) => x !== m.id))
            refreshJudgeStatus()
          },
        },
      ])
    },
    [refreshJudgeStatus],
  )

  // ダウンロード済みのモデル一覧 (executorch + Hy-MT2 + bench 専用)
  const downloadedIds = aiSettings.downloadedModelIds ?? []
  const benchmarkableModels = ALL_BENCHMARK_MODELS.filter((m) => {
    if (m.backend === 'executorch') return downloadedIds.includes(m.baseId ?? m.id)
    if (m.kind === 'translation') return aiSettings.hyMt2Downloaded === true
    if (m.backend === 'llama.rn') return judgeStatus[m.llamaModel.id]?.downloaded === true
    return false
  })

  const isRunning = outerProgress !== null

  const visibleJudgeModels = BENCH_ONLY_LLAMA_MODELS

  const toggleChecked = useCallback(
    (id) => {
      if (isRunning) return
      setCheckedIds((prev) =>
        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
      )
    },
    [isRunning],
  )

  const selectAll = useCallback(() => {
    if (isRunning) return
    setCheckedIds(benchmarkableModels.map((m) => m.id))
  }, [benchmarkableModels, isRunning])

  const clearSelection = useCallback(() => {
    if (isRunning) return
    setCheckedIds([])
  }, [isRunning])

  const onRun = useCallback(async () => {
    if (checkedIds.length === 0 || isRunning) return

    // ALL_BENCHMARK_MODELS 順に正規化 (UI のチェック順より stable)
    const targets = benchmarkableModels.filter((m) => checkedIds.includes(m.id))
    cancelledRef.current = false

    // run 開始時に device 情報をログ — 完了モデルブロックは個別に出すので
    // metro console を遡れば全結果が連続して見える。最後に full text も出す。
    console.log('[benchmark] ===== start =====')
    console.log(buildDeviceBlock(deviceInfo))

    // この run で集めた結果。終了時の full text 用に保存済み履歴とマージする。
    const runResults = {}
    let completedCount = 0
    try {
      for (let i = 0; i < targets.length; i++) {
        if (cancelledRef.current) break
        const model = targets[i]
        setOuterProgress({
          modelIdx: i,
          total: targets.length,
          modelName: model.displayName,
          kind: model.kind,
        })
        const raw = await runBenchmark(model, { tests })
        // cancel された (部分結果) は保存しない — 比較対象として
        // 不完全な数字が混ざるのを避ける
        if (raw && !raw.cancelled) {
          // 今回流さなかったテストの前回の結果は残す
          const result = mergeGenerationResult(savedResults[raw.modelId], raw, tests)
          await saveBenchmarkResult(result)
          setSavedResults((prev) => ({ ...prev, [result.modelId]: result }))
          runResults[result.modelId] = result
          completedCount += 1
          console.log(`[benchmark] result\n${buildResultBlock(result)}`)
        }
        if (cancelledRef.current || raw?.cancelled) break
      }
      if (cancelledRef.current) {
        showToast({
          title: 'Cancelled',
          body:
            completedCount > 0
              ? `${completedCount} model${completedCount > 1 ? 's' : ''} saved before cancel`
              : 'No results saved',
        })
      } else {
        showToast({
          title: 'Benchmark complete',
          body: `${completedCount} model${completedCount > 1 ? 's' : ''} measured`,
        })
      }
    } catch (err) {
      showErrorToast({
        title: 'Benchmark error',
        body: err?.message ?? 'Unknown error',
      })
    } finally {
      // 終了時に保存済み (履歴 + この run) をまとめて 1 ブロックでログ。
      // ユーザはここから一括コピーできる。
      const merged = { ...savedResults, ...runResults }
      const mergedEntries = Object.values(merged).sort(
        (a, b) => (a.runAt ?? 0) - (b.runAt ?? 0),
      )
      console.log('[benchmark] ===== full results =====')
      console.log(buildClipboardText(deviceInfo, mergedEntries))
      console.log('[benchmark] ===== end =====')
      setOuterProgress(null)
      setCancelling(false)
      reset()
    }
  }, [
    checkedIds,
    benchmarkableModels,
    isRunning,
    runBenchmark,
    reset,
    deviceInfo,
    savedResults,
    tests,
  ])

  const onCancel = useCallback(() => {
    if (!isRunning || cancelling) return
    setCancelling(true)
    cancelledRef.current = true
    cancel()
  }, [isRunning, cancelling, cancel])

  const onClearAll = useCallback(() => {
    Alert.alert('Clear All Results', 'Delete all saved benchmark results?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          await clearBenchmarkResults()
          setSavedResults({})
          showToast({ title: 'Cleared', body: 'All results removed' })
        },
      },
    ])
  }, [])

  const savedEntries = Object.values(savedResults).sort(
    (a, b) => (a.runAt ?? 0) - (b.runAt ?? 0),
  )

  const onCopy = useCallback(async () => {
    if (savedEntries.length === 0) return
    const text = buildClipboardText(deviceInfo, savedEntries)
    try {
      await Clipboard.setStringAsync(text)
      showToast({ title: 'Copied', body: 'Benchmark text copied to clipboard' })
    } catch (err) {
      showErrorToast({ title: 'Copy failed', body: err?.message ?? 'Unknown error' })
    }
  }, [deviceInfo, savedEntries])

  const innerLabel = (() => {
    if (phase === 'loading') return 'loading model…'
    if (phase === 'running' && progress) {
      if (outerProgress?.kind === 'judge') {
        return `${progress.setId} · item ${progress.promptIdx + 1}/${progress.total}`
      }
      if (outerProgress?.kind === 'embed') {
        return `embedding ${progress.promptIdx + 1}/${progress.total}`
      }
      return `prompt ${progress.promptIdx + 1}/${progress.total} — ${progress.label ?? ''}`
    }
    return null
  })()

  const runLabel =
    checkedIds.length === 0
      ? 'Run Benchmark'
      : `Run Benchmark (${checkedIds.length})`

  const progressTitle = isRunning
    ? `Model ${outerProgress.modelIdx + 1}/${outerProgress.total} — ${outerProgress.modelName}`
    : null

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={['top', 'right', 'left']}
    >
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          disabled={isRunning}
        >
          <Text
            style={[
              styles.backText,
              { color: isRunning ? theme.textMuted : colors.primary },
            ]}
          >
            ← Back
          </Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Benchmark Lab</Text>
        <View style={styles.headerSide} />
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.contentContainer}>
        {/* Device specs */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Device</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <View style={styles.deviceRow}>
              <Text style={[styles.deviceLabel, { color: theme.textMuted }]}>Model</Text>
              <Text style={[styles.deviceValue, { color: theme.text }]}>
                {deviceInfo.modelName ?? 'unknown'}
              </Text>
            </View>
            <View style={styles.deviceRow}>
              <Text style={[styles.deviceLabel, { color: theme.textMuted }]}>OS</Text>
              <Text style={[styles.deviceValue, { color: theme.text }]}>
                {deviceInfo.osName ?? '?'} {deviceInfo.osVersion ?? ''}
              </Text>
            </View>
            <View style={styles.deviceRow}>
              <Text style={[styles.deviceLabel, { color: theme.textMuted }]}>RAM</Text>
              <Text style={[styles.deviceValue, { color: theme.text }]}>
                {fmtBytes(deviceInfo.totalMemory)}
              </Text>
            </View>
          </View>
        </View>

        {/* Picker */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              Pick models to compare
            </Text>
            {benchmarkableModels.length > 0 && !isRunning && (
              <View style={styles.headerActions}>
                <TouchableOpacity
                  onPress={selectAll}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={[styles.headerActionText, { color: colors.primary }]}>
                    All
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={clearSelection}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={[styles.headerActionText, { color: theme.textMuted }]}>
                    Clear
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            {benchmarkableModels.length === 0 ? (
              <Text style={[styles.modelHint, { color: theme.textMuted, marginTop: 0 }]}>
                No downloaded models. Go to AI Settings to download one first.
              </Text>
            ) : (
              benchmarkableModels.map((model) => {
                const isChecked = checkedIds.includes(model.id)
                return (
                  <TouchableOpacity
                    key={model.id}
                    style={[
                      styles.modelRow,
                      { borderColor: theme.border },
                      isChecked && styles.modelRowSelected,
                    ]}
                    onPress={() => toggleChecked(model.id)}
                    disabled={isRunning}
                  >
                    <View style={styles.modelRowLeft}>
                      <View
                        style={[
                          styles.checkbox,
                          { borderColor: isChecked ? colors.primary : colors.gray },
                          isChecked && { backgroundColor: colors.primary },
                        ]}
                      >
                        {isChecked && <Text style={styles.checkmark}>✓</Text>}
                      </View>
                      <View style={{ flex: 1 }}>
                        <View style={styles.modelNameRow}>
                          <Text style={[styles.modelName, { color: theme.text }]}>
                            {model.displayName}
                          </Text>
                          <Text
                            style={[
                              styles.kindBadge,
                              {
                                color:
                                  model.kind === 'summary'
                                    ? theme.textMuted
                                    : colors.bluePrimary,
                                borderColor:
                                  model.kind === 'summary'
                                    ? theme.border
                                    : colors.bluePrimary,
                              },
                            ]}
                          >
                            {model.kind === 'summary' ? 'generation' : model.kind}
                          </Text>
                        </View>
                        <Text style={[styles.modelNote, { color: theme.textMuted }]}>
                          {model.notes}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                )
              })
            )}

            <View style={styles.testRow}>
              <Text style={[styles.modelNote, { color: theme.textMuted }]}>Generation models run:</Text>
              {BENCH_TESTS.map((t) => {
                const on = tests.includes(t.id)
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.testChip, { borderColor: on ? colors.primary : theme.border }, on && { backgroundColor: colors.primary }]}
                    onPress={() => toggleTest(t.id)}
                    disabled={isRunning}
                  >
                    <Text style={[styles.testChipText, { color: on ? colors.white : theme.text }]}>{t.label}</Text>
                  </TouchableOpacity>
                )
              })}
            </View>

            {isRunning ? (
              <>
                <View
                  style={[
                    styles.progressBox,
                    { borderColor: theme.border, backgroundColor: theme.background },
                  ]}
                >
                  <Text style={[styles.progressTitle, { color: theme.text }]}>
                    {progressTitle}
                  </Text>
                  {!!innerLabel && (
                    <Text style={[styles.progressSub, { color: theme.textMuted }]}>
                      {innerLabel}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  style={[
                    styles.runButton,
                    {
                      borderColor: cancelling ? theme.border : colors.redSecondary,
                      backgroundColor: 'transparent',
                    },
                  ]}
                  onPress={onCancel}
                  disabled={cancelling}
                >
                  <Text
                    style={[
                      styles.runButtonText,
                      { color: cancelling ? theme.textMuted : colors.redSecondary },
                    ]}
                  >
                    {cancelling ? 'Cancelling…' : 'Cancel'}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <TouchableOpacity
                style={[
                  styles.runButton,
                  {
                    borderColor:
                      checkedIds.length === 0 ? theme.border : colors.primary,
                    backgroundColor:
                      checkedIds.length === 0 ? 'transparent' : colors.primary,
                  },
                ]}
                onPress={onRun}
                disabled={checkedIds.length === 0}
              >
                <Text
                  style={[
                    styles.runButtonText,
                    {
                      color:
                        checkedIds.length === 0 ? theme.textMuted : colors.white,
                    },
                  ]}
                >
                  {runLabel}
                </Text>
              </TouchableOpacity>
            )}

            <Text style={[styles.modelHint, { color: theme.textMuted }]}>
              Runs each checked model in turn. Generation models run the tests
              picked above (Summary: 3 English prompts; Digest: 30 Japanese
              articles); a test not run keeps its last result. Translation runs
              EN→JA prompts, judge and embedding models their fixed sets. Cancel
              stops between prompts; the in-progress model's results are dropped.
            </Text>
          </View>
        </View>

        {/* SemIf judge models (bench-only download) */}
        {visibleJudgeModels.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
              Bench-only models
            </Text>
            <View style={[styles.card, { backgroundColor: theme.card }]}>
              {visibleJudgeModels.map((m) => {
                const st = judgeStatus[m.id]
                const gate = canRunOnDevice(m)
                const dl = judgeDl?.id === m.id ? judgeDl : null
                return (
                  <View key={m.id} style={[styles.judgeRow, { borderColor: theme.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.modelName, { color: theme.text }]}>
                        {m.displayName}
                      </Text>
                      <Text style={[styles.modelNote, { color: theme.textMuted }]}>
                        {st?.downloaded
                          ? `Downloaded · ${fmtBytes(st.bytes)}`
                          : dl
                            ? `Downloading… ${Math.round(dl.percent * 100)}%`
                            : gate.ok
                              ? `${fmtBytes(m.expectedBytes)} · not downloaded`
                              : gate.reason}
                      </Text>
                    </View>
                    {st?.downloaded ? (
                      <TouchableOpacity
                        onPress={() => onDeleteJudge(m)}
                        disabled={isRunning}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text style={[styles.headerActionText, { color: colors.redSecondary }]}>
                          Delete
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        onPress={() => onDownloadJudge(m)}
                        disabled={!!judgeDl || !gate.ok || isRunning}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text
                          style={[
                            styles.headerActionText,
                            { color: judgeDl || !gate.ok ? theme.textMuted : colors.primary },
                          ]}
                        >
                          Download
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )
              })}
              <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                LFM3, judge models (3 fixed Japanese sets: political insults, interest match, chat guard) and the embedding model. Downloads here only; no feature uses these models.
              </Text>
            </View>
          </View>
        )}

        {/* Saved results */}
        {savedEntries.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>
                Results
              </Text>
              <View style={styles.headerActions}>
                <TouchableOpacity
                  onPress={onCopy}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={[styles.headerActionText, { color: colors.primary }]}>
                    Copy
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={onClearAll}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={[styles.headerActionText, { color: colors.redSecondary }]}>
                    Clear
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {savedEntries.map((r) => {
              const model = getBenchmarkModelById(r.modelId)
              const kind = model?.kind ?? 'summary'
              const view = kind === 'summary' ? generationView(r) : { kind, prompts: r.prompts ?? [] }
              const verdict = evaluateResult(kind === 'summary' ? { ...r, prompts: view.prompts } : r, view.kind)
              const verdictColor = TIER_COLORS[verdict.tier] ?? TIER_COLORS.unknown
              const prompts = view.prompts
              const avgRate =
                prompts.length > 0
                  ? prompts.reduce((s, p) => s + (p.charsPerSec ?? 0), 0) /
                    prompts.length
                  : 0
              const avgTtft =
                prompts.length > 0
                  ? prompts.reduce((s, p) => s + (p.ttftMs ?? 0), 0) /
                    prompts.length
                  : 0
              return (
                <View
                  key={r.modelId}
                  style={[
                    styles.card,
                    { backgroundColor: theme.card, marginBottom: 12 },
                  ]}
                >
                  <Text style={[styles.resultModelName, { color: theme.text }]}>
                    {model?.displayName ?? r.modelId}
                  </Text>
                  <Text style={[styles.resultMeta, { color: theme.textMuted }]}>
                    {fmtDate(r.runAt)} · {kind}
                  </Text>

                  <View
                    style={[
                      styles.verdictBox,
                      { borderColor: verdictColor, backgroundColor: `${verdictColor}15` },
                    ]}
                  >
                    <Text style={[styles.verdictLabel, { color: verdictColor }]}>
                      {verdict.label}
                    </Text>
                    {!!verdict.detail && (
                      <Text style={[styles.verdictDetail, { color: theme.text }]}>
                        {verdict.detail}
                      </Text>
                    )}
                  </View>

                  {kind === 'judge' ? (
                    <>
                      <View style={[styles.divider, { backgroundColor: theme.border }]} />
                      <Text style={[styles.promptLabel, { color: theme.textMuted }]}>
                        Cold load {r.coldLoadMs > 0 ? fmtMs(r.coldLoadMs) : '(warm)'}
                        {r.judge?.runtime ? ` · ${r.judge.runtime}` : ''}
                        {r.judge?.decisionType ? ` (${r.judge.decisionType})` : ''}
                      </Text>
                      {judgeSetsOf(r).map((set) => {
                        const x = summarizeJudgeItems(set.items)
                        return (
                          <View key={set.id} style={styles.promptRow}>
                            <Text style={[styles.promptLabel, { color: theme.textMuted }]}>
                              {set.label}: {x.correct}/{x.total} · missed {x.missed} · false hits {x.falseHits} · {Math.round(x.avgMs)} ms/item
                            </Text>
                            {set.items.map((it) => (
                              <Text
                                key={it.id}
                                style={[
                                  styles.promptMetric,
                                  { color: it.correct ? theme.text : colors.redSecondary },
                                ]}
                              >
                                {it.correct ? '✓' : '✗'} #{it.id} exp {it.expected ? 'yes' : 'no'} · p={fmtP(it.p)} · {Math.round(it.ms)} ms
                                {it.note ? ` · ${it.note}` : ''}
                              </Text>
                            ))}
                          </View>
                        )
                      })}
                      {!!r.judge?.error && (
                        <Text style={[styles.promptMetric, { color: colors.redSecondary }]}>
                          {r.judge.error}
                        </Text>
                      )}
                    </>
                  ) : kind === 'embed' ? (
                    <>
                      <View style={[styles.divider, { backgroundColor: theme.border }]} />
                      {(r.embed?.variants ?? []).map((v) => (
                        <View key={v.key} style={styles.promptRow}>
                          <Text style={[styles.promptLabel, { color: theme.textMuted }]}>
                            {v.key}: top {v.k} hits {v.hits} · related ranks {v.relatedRanks.join(', ')}
                          </Text>
                          <Text style={[styles.promptMetric, { color: theme.text }]}>
                            top {v.top.map((t) => `${t.id}${t.related ? '*' : ''}`).join(' ')} · score {v.min.toFixed(2)}–{v.max.toFixed(2)}
                          </Text>
                          {v.hubs.length > 0 && (
                            <Text style={[styles.promptMetric, { color: theme.textMuted }]}>
                              hubs {v.hubs.map((h) => `${h.id} ${h.count}/${h.of}`).join(' ')}
                            </Text>
                          )}
                        </View>
                      ))}
                      {!!r.embed?.error && (
                        <Text style={[styles.promptMetric, { color: colors.redSecondary }]}>
                          {r.embed.error}
                        </Text>
                      )}
                    </>
                  ) : (
                  <>
                  <View style={styles.resultStatsRow}>
                    <View style={styles.resultStatCell}>
                      <Text style={[styles.resultStatLabel, { color: theme.textMuted }]}>
                        Cold load
                      </Text>
                      <Text style={[styles.resultStatValue, { color: theme.text }]}>
                        {r.coldLoadMs > 0 ? fmtMs(r.coldLoadMs) : '(warm)'}
                      </Text>
                    </View>
                    <View style={styles.resultStatCell}>
                      <Text style={[styles.resultStatLabel, { color: theme.textMuted }]}>
                        Avg TTFT
                      </Text>
                      <Text style={[styles.resultStatValue, { color: theme.text }]}>
                        {fmtMs(avgTtft)}
                      </Text>
                    </View>
                    <View style={styles.resultStatCell}>
                      <Text style={[styles.resultStatLabel, { color: theme.textMuted }]}>
                        Avg decode
                      </Text>
                      <Text style={[styles.resultStatValue, { color: theme.text }]}>
                        {fmtRate(avgRate)}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.divider, { backgroundColor: theme.border }]} />

                  {(r.prompts ?? []).map((p) => (
                    <View key={`${p.test ?? 'summary'}-${p.promptId}`} style={styles.promptRow}>
                      <Text style={[styles.promptLabel, { color: theme.textMuted }]}>
                        {kind === 'summary' ? `${TEST_LABELS[p.test ?? 'summary']} · ` : ''}{p.label}
                      </Text>
                      <View style={styles.promptMetrics}>
                        <Text style={[styles.promptMetric, { color: theme.text }]}>
                          TTFT {fmtMs(p.ttftMs)}
                        </Text>
                        <Text style={[styles.promptMetric, { color: theme.text }]}>
                          {fmtRate(p.charsPerSec)}
                        </Text>
                        <Text style={[styles.promptMetric, { color: theme.textMuted }]}>
                          {p.chars} chars in {fmtMs(p.totalMs)}
                        </Text>
                      </View>
                      {p.output != null && (
                        <Text style={[styles.promptMetric, { color: theme.text, marginTop: 4 }]} selectable>
                          {p.expect ? `(expected: ${p.expect})\n` : ''}
                          {p.output}
                        </Text>
                      )}
                    </View>
                  ))}
                  {!!r.error && (
                    <Text style={[styles.promptMetric, { color: colors.redSecondary }]}>
                      {r.error}
                    </Text>
                  )}
                  </>
                  )}
                </View>
              )
            })}
          </View>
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
  backButton: { minWidth: 64 },
  backText: { fontSize: fontSize.normal, fontWeight: '600' },
  title: { fontSize: fontSize.large, fontWeight: '600', textAlign: 'center' },
  headerSide: { minWidth: 64 },
  body: { flex: 1 },
  contentContainer: { paddingBottom: 40 },
  section: { marginTop: 24, paddingHorizontal: 16 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: fontSize.normal,
    fontWeight: '600',
    color: colors.gray,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  headerActions: { flexDirection: 'row', gap: 14 },
  headerActionText: { fontSize: fontSize.small, fontWeight: '600' },
  card: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  deviceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  deviceLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  deviceValue: { fontSize: fontSize.normal, fontWeight: '500' },
  modelRow: {
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 8,
    padding: 12,
  },
  modelRowSelected: { borderColor: colors.primary },
  modelRowLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    gap: 10,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  checkmark: { color: colors.white, fontSize: 13, fontWeight: '900', lineHeight: 14 },
  modelNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  modelName: { fontSize: fontSize.normal, fontWeight: '500', marginBottom: 2 },
  testRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 },
  testChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  testChipText: { fontSize: 12, fontWeight: '600' },
  kindBadge: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modelNote: { fontSize: fontSize.small, lineHeight: 18 },
  modelHint: {
    fontSize: fontSize.small,
    lineHeight: 18,
    marginTop: 12,
    fontStyle: 'italic',
  },
  progressBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  progressTitle: { fontSize: fontSize.small, fontWeight: '600' },
  progressSub: { fontSize: fontSize.small, marginTop: 4 },
  runButton: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  runButtonText: { fontSize: fontSize.normal, fontWeight: '600', textAlign: 'center' },
  resultModelName: { fontSize: fontSize.normal, fontWeight: '600' },
  resultMeta: { fontSize: fontSize.small, marginTop: 2 },
  verdictBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  verdictLabel: { fontSize: fontSize.normal, fontWeight: '700' },
  verdictDetail: { fontSize: fontSize.small, lineHeight: 18, marginTop: 4 },
  resultStatsRow: {
    flexDirection: 'row',
    marginTop: 12,
    gap: 12,
  },
  resultStatCell: { flex: 1 },
  resultStatLabel: {
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  resultStatValue: {
    fontSize: fontSize.small,
    fontWeight: '600',
    marginTop: 2,
  },
  divider: { height: 1, marginVertical: 12 },
  judgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  promptRow: { marginBottom: 8 },
  promptLabel: {
    fontSize: fontSize.small,
    fontWeight: '600',
    marginBottom: 4,
  },
  promptMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  promptMetric: { fontSize: fontSize.small },
})
