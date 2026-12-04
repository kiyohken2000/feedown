import React, { useState, useCallback, useContext, useEffect } from 'react'
import {
  StatusBar,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Alert,
  ScrollView,
  Switch,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useNavigation } from '@react-navigation/native'
import { colors, fontSize, getThemeColors } from '../../theme'
import { useTheme } from '../../contexts/ThemeContext'
import { useAi } from '../../contexts/AiContext'
import { FEEDOWN_LLM_MODELS } from '../../ai/models'
import { OUTPUT_LANGUAGES, TTS_VOICE_OPTIONS } from '../../ai/aiStorage'
import { showToast, showErrorToast } from '../../utils/showToast'
import Spinner from 'react-native-loading-spinner-overlay'
import {
  HY_MT2_TRANSLATION_MODEL,
  BGE_M3_EMBEDDING_MODEL,
  D1_2B_MODEL,
  canRunOnDevice,
  getDeviceRamBytes,
  downloadModel as downloadLlamaModel,
  deleteModel as deleteLlamaModel,
  getModelStatus as getLlamaModelStatus,
} from '../../ai/llama'
import { clearEmbeddings } from '../../ai/similar/embeddingStore'
import { stopEmbedding } from '../../ai/similar/embedder'
import { clearTopicScores } from '../../ai/decision/topicStore'
import {
  HIGHLIGHT_TOPICS,
  MAX_HIGHLIGHT_TOPICS,
  activeTopicKeys,
  buildTopicSuggestionMessages,
  parseTopicSuggestions,
  suggestedTopic,
} from '../../ai/decision/topics'
import { stripThinkTags } from '../../ai/jsonOutput'
import { FeedsContext } from '../../contexts/FeedsContext'

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return ''
  const KB = 1024
  const MB = KB * 1024
  const GB = MB * 1024
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`
  if (bytes >= MB) return `${(bytes / MB).toFixed(0)} MB`
  if (bytes >= KB) return `${(bytes / KB).toFixed(0)} KB`
  return `${bytes} B`
}

export default function AiSettings() {
  const navigation = useNavigation()
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const {
    llm,
    settings: aiSettings,
    updateSettings: updateAiSettings,
    getModelSize,
    deleteModel,
    cancelDownload,
  } = useAi()
  // const { llm, tts, settings: aiSettings, updateSettings: updateAiSettings } = useAi()  // TTS: restore tts when re-enabling
  const [isLoading, setIsLoading] = useState(false)
  const [modelSizes, setModelSizes] = useState({})
  // Hy-MT2 (translation specialist) — separate DL flow from executorch models.
  const [hyMt2Status, setHyMt2Status] = useState({ downloaded: false, bytes: 0 })
  const [hyMt2DlProgress, setHyMt2DlProgress] = useState(0)
  const [hyMt2Downloading, setHyMt2Downloading] = useState(false)
  // bge-m3 for the "For you" marks — same separate DL flow as Hy-MT2
  const [similarStatus, setSimilarStatus] = useState({ downloaded: false, bytes: 0 })
  const [similarDlProgress, setSimilarDlProgress] = useState(0)
  const [similarDownloading, setSimilarDownloading] = useState(false)
  // d1 2B (decision model) for topic highlights (#25) and the chat guard (#30)
  const [d1Status, setD1Status] = useState({ downloaded: false, bytes: 0 })
  const [d1DlProgress, setD1DlProgress] = useState(0)
  const [d1Downloading, setD1Downloading] = useState(false)
  const ramBytes = getDeviceRamBytes()
  const ramGate = canRunOnDevice(HY_MT2_TRANSLATION_MODEL, ramBytes)
  // useLLM は単一インスタンスで selectedModel のみ追跡するため、DL 中の
  // モデル切替/AI 無効化は中途半端な partial file を残す。グローバル lock
  // で他モデルの選択と AI Switch を一時的に封じる。
  const isAnyDownloading = llm.downloadProgress > 0 && llm.downloadProgress < 1

  const downloadedKey = (aiSettings.downloadedModelIds ?? []).join(',')
  useEffect(() => {
    let cancelled = false
    const ids = aiSettings.downloadedModelIds ?? []
    if (ids.length === 0) {
      setModelSizes({})
      return
    }
    Promise.all(ids.map((id) => getModelSize(id).then((bytes) => [id, bytes])))
      .then((entries) => {
        if (!cancelled) setModelSizes(Object.fromEntries(entries))
      })
      .catch(() => { /* ignore */ })
    return () => { cancelled = true }
  }, [downloadedKey, getModelSize])

  // Refresh Hy-MT2 on-disk status when the screen mounts or after DL/delete.
  const refreshHyMt2Status = useCallback(async () => {
    const status = await getLlamaModelStatus(HY_MT2_TRANSLATION_MODEL)
    setHyMt2Status(status)
  }, [])
  useEffect(() => { refreshHyMt2Status() }, [refreshHyMt2Status])

  const startHyMt2Download = useCallback(async () => {
    setHyMt2Downloading(true)
    setHyMt2DlProgress(0)
    try {
      await downloadLlamaModel(HY_MT2_TRANSLATION_MODEL, ({ percent }) => {
        setHyMt2DlProgress(percent)
      })
      await refreshHyMt2Status()
      await updateAiSettings({ hyMt2Downloaded: true, translationEngine: 'hy-mt2' })
      showToast({ title: 'Downloaded', body: 'Hy-MT2 translation model ready' })
    } catch (err) {
      showErrorToast({ title: 'Download Failed', body: err?.message ?? 'Try again later' })
    } finally {
      setHyMt2Downloading(false)
      setHyMt2DlProgress(0)
    }
  }, [refreshHyMt2Status, updateAiSettings])

  const handleToggleHyMt2 = useCallback(async (value) => {
    if (value) {
      if (!ramGate.ok) {
        Alert.alert('Not supported on this device', ramGate.reason)
        return
      }
      if (hyMt2Status.downloaded) {
        await updateAiSettings({ hyMt2Downloaded: true, translationEngine: 'hy-mt2' })
      } else {
        // Auto-start DL on toggle ON. translationEngine flips after DL success.
        startHyMt2Download()
      }
    } else {
      await updateAiSettings({ translationEngine: 'lfm' })
    }
  }, [ramGate, hyMt2Status, updateAiSettings, startHyMt2Download])

  const handleDeleteHyMt2 = useCallback(() => {
    const sizeLabel = formatBytes(hyMt2Status.bytes)
    Alert.alert(
      'Delete Translation Model',
      `Delete Hy-MT2 1.8B${sizeLabel ? ` (${sizeLabel})` : ''}? Translation will fall back to the general LFM2.5 model until you re-download.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsLoading(true)
              await deleteLlamaModel(HY_MT2_TRANSLATION_MODEL)
              await refreshHyMt2Status()
              await updateAiSettings({ hyMt2Downloaded: false, translationEngine: 'lfm' })
              showToast({ title: 'Deleted', body: 'Hy-MT2 removed' })
            } catch (err) {
              showErrorToast({ title: 'Error', body: err?.message ?? 'Failed to delete' })
            } finally {
              setIsLoading(false)
            }
          },
        },
      ],
    )
  }, [hyMt2Status, refreshHyMt2Status, updateAiSettings])

  const refreshSimilarStatus = useCallback(async () => {
    setSimilarStatus(await getLlamaModelStatus(BGE_M3_EMBEDDING_MODEL))
  }, [])
  useEffect(() => { refreshSimilarStatus() }, [refreshSimilarStatus])

  const handleToggleSimilar = useCallback(async (value) => {
    if (!value) {
      await updateAiSettings({ similarEnabled: false })
      return
    }
    if (similarStatus.downloaded) {
      await updateAiSettings({ similarEnabled: true, similarDownloaded: true })
      return
    }
    setSimilarDownloading(true)
    setSimilarDlProgress(0)
    try {
      await downloadLlamaModel(BGE_M3_EMBEDDING_MODEL, ({ percent }) => setSimilarDlProgress(percent))
      await refreshSimilarStatus()
      await updateAiSettings({ similarEnabled: true, similarDownloaded: true })
      showToast({ title: 'Downloaded', body: 'Articles like your favorites will be marked "For you"' })
    } catch (err) {
      showErrorToast({ title: 'Download Failed', body: err?.message ?? 'Try again later' })
    } finally {
      setSimilarDownloading(false)
      setSimilarDlProgress(0)
    }
  }, [similarStatus, refreshSimilarStatus, updateAiSettings])

  const d1Gate = canRunOnDevice(D1_2B_MODEL, ramBytes)
  const refreshD1Status = useCallback(async () => {
    setD1Status(await getLlamaModelStatus(D1_2B_MODEL))
  }, [])
  useEffect(() => { refreshD1Status() }, [refreshD1Status])

  // Applies `changes` once d1 2B is on the device, downloading it first
  const withD1 = useCallback(async (changes) => {
    if (d1Status.downloaded) {
      await updateAiSettings({ ...changes, d1Downloaded: true })
      return
    }
    if (!d1Gate.ok) {
      Alert.alert('Not supported on this device', d1Gate.reason)
      return
    }
    setD1Downloading(true)
    setD1DlProgress(0)
    try {
      await downloadLlamaModel(D1_2B_MODEL, ({ percent }) => setD1DlProgress(percent))
      await refreshD1Status()
      await updateAiSettings({ ...changes, d1Downloaded: true })
      showToast({ title: 'Downloaded', body: 'Decision model ready' })
    } catch (err) {
      showErrorToast({ title: 'Download Failed', body: err?.message ?? 'Try again later' })
    } finally {
      setD1Downloading(false)
      setD1DlProgress(0)
    }
  }, [d1Status, d1Gate, refreshD1Status, updateAiSettings])

  const suggestedTopics = aiSettings.suggestedTopics ?? []
  const selectedTopics = activeTopicKeys(aiSettings.highlightTopics, suggestedTopics)

  // Topics from the user's own articles: the generation model (summary model)
  // reads recent titles and names the topics that come up often.
  const { articles } = useContext(FeedsContext)
  const [suggesting, setSuggesting] = useState(false)
  const suggestTopics = useCallback(async () => {
    if (!llm.isReady || llm.isGenerating || suggesting) return
    const titles = articles.slice(0, 60).map((a) => a.title).filter(Boolean)
    if (titles.length < 10) {
      showErrorToast({ title: 'Not enough articles', body: 'Load more articles first' })
      return
    }
    setSuggesting(true)
    try {
      llm.configure({ generationConfig: { temperature: 0.3, topP: 0.9, maxNewTokens: 160 } })
      const text = await llm.generate(
        buildTopicSuggestionMessages(titles, aiSettings.outputLanguage ?? 'ja'),
      )
      const labels = parseTopicSuggestions(stripThinkTags(text))
      console.log(`[topics] suggested: ${labels.join(' / ')} (raw ${JSON.stringify(text)})`)
      if (labels.length === 0) {
        showErrorToast({ title: 'No topics found', body: 'Try again, or try another model' })
        return
      }
      const next = labels.map((label) => ({ key: suggestedTopic(label).key, label }))
      // Selections of topics that were not suggested again are dropped
      await updateAiSettings({
        suggestedTopics: next,
        highlightTopics: activeTopicKeys(aiSettings.highlightTopics, next),
      })
    } catch (err) {
      showErrorToast({ title: 'Could not suggest topics', body: err?.message ?? 'Try again later' })
    } finally {
      setSuggesting(false)
    }
  }, [llm, suggesting, articles, aiSettings.outputLanguage, aiSettings.highlightTopics, updateAiSettings])
  const toggleTopic = useCallback((key) => {
    if (selectedTopics.includes(key)) {
      updateAiSettings({ highlightTopics: selectedTopics.filter((k) => k !== key) })
      return
    }
    if (selectedTopics.length >= MAX_HIGHLIGHT_TOPICS) {
      showToast({ title: `Up to ${MAX_HIGHLIGHT_TOPICS} topics`, body: 'Turn one off first' })
      return
    }
    withD1({ highlightTopics: [...selectedTopics, key] })
  }, [selectedTopics, updateAiSettings, withD1])

  const handleToggleGuard = useCallback((value) => {
    if (!value) {
      updateAiSettings({ chatGuardEnabled: false })
      return
    }
    withD1({ chatGuardEnabled: true })
  }, [updateAiSettings, withD1])

  const handleDeleteD1 = useCallback(() => {
    Alert.alert(
      'Delete Model',
      `Delete the decision model${d1Status.bytes ? ` (${formatBytes(d1Status.bytes)})` : ''}? Topic highlights and the chat check stop until you turn them on again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsLoading(true)
              await updateAiSettings({ d1Downloaded: false, highlightTopics: [], chatGuardEnabled: false })
              await deleteLlamaModel(D1_2B_MODEL)
              await clearTopicScores()
              await refreshD1Status()
              showToast({ title: 'Deleted', body: 'Decision model removed' })
            } catch (err) {
              showErrorToast({ title: 'Error', body: err?.message ?? 'Failed to delete' })
            } finally {
              setIsLoading(false)
            }
          },
        },
      ],
    )
  }, [d1Status, refreshD1Status, updateAiSettings])

  const handleDeleteSimilar = useCallback(() => {
    Alert.alert(
      'Delete Model',
      `Delete the "For you" model${similarStatus.bytes ? ` (${formatBytes(similarStatus.bytes)})` : ''}? The marks stop until you turn it on again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsLoading(true)
              await updateAiSettings({ similarEnabled: false, similarDownloaded: false })
              await stopEmbedding()
              await deleteLlamaModel(BGE_M3_EMBEDDING_MODEL)
              await clearEmbeddings()
              await refreshSimilarStatus()
              showToast({ title: 'Deleted', body: '"For you" model removed' })
            } catch (err) {
              showErrorToast({ title: 'Error', body: err?.message ?? 'Failed to delete' })
            } finally {
              setIsLoading(false)
            }
          },
        },
      ],
    )
  }, [similarStatus, refreshSimilarStatus, updateAiSettings])

  const handleDeleteModel = useCallback((model) => {
    const sizeLabel = formatBytes(modelSizes[model.id])
    Alert.alert(
      'Delete Model',
      `Delete "${model.displayName}"${sizeLabel ? ` (${sizeLabel})` : ''}? You can re-download it later, but it may take several minutes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsLoading(true)
              await deleteModel(model.id)
              setModelSizes((prev) => {
                const next = { ...prev }
                delete next[model.id]
                return next
              })
              showToast({ title: 'Deleted', body: `${model.displayName} removed` })
            } catch (err) {
              showErrorToast({ title: 'Error', body: err?.message ?? 'Failed to delete model' })
            } finally {
              setIsLoading(false)
            }
          },
        },
      ],
    )
  }, [deleteModel, modelSizes])

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={['top', 'right', 'left']}
    >
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.backText, { color: colors.primary }]}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>On-Device AI</Text>
        <View style={styles.headerSide} />
      </View>

      <ScrollView style={styles.body} contentContainerStyle={styles.contentContainer}>
        {/* On-Device AI */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>On-Device AI</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            {/* Enable toggle */}
            <View style={styles.toggleRow}>
              <View>
                <Text style={[styles.toggleLabel, { color: theme.text }]}>AI Summary</Text>
                <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                  Summarize articles using an on-device LLM
                </Text>
              </View>
              <Switch
                value={aiSettings.enabled}
                onValueChange={(v) => updateAiSettings({ enabled: v })}
                disabled={isAnyDownloading}
                trackColor={{ false: '#767577', true: colors.primary }}
                thumbColor={aiSettings.enabled ? colors.white : '#f4f3f4'}
              />
            </View>

            {/* Model selection */}
            {aiSettings.enabled && (
              <>
                <Text style={[styles.label, styles.modelLabel, { color: theme.textMuted }]}>
                  Model
                </Text>
                {FEEDOWN_LLM_MODELS.map((model) => {
                  const modelRamGate = canRunOnDevice(model, ramBytes)
                  const isSelected = aiSettings.selectedModelId === model.id
                  const isDownloadedLocally = (aiSettings.downloadedModelIds ?? []).includes(model.id)
                  const isActive = isSelected && llm.isReady
                  const progress = isSelected ? llm.downloadProgress : 0
                  const isDownloading = isSelected && aiSettings.downloadEnabled && progress > 0 && progress < 1
                  const isPending = isSelected && aiSettings.downloadEnabled && !isActive && !isDownloading
                  const sizeLabel = formatBytes(modelSizes[model.id])
                  const canDelete = isDownloadedLocally && !isActive && !isDownloading && !isPending
                  // DL 中は selected 以外の行をロック。RAM 不足の行も同じ
                  // disabled 扱いだが理由が違うので warning 表記は別系統。
                  const lockedByOtherDownload = isAnyDownloading && !isSelected
                  const rowDisabled = !modelRamGate.ok || lockedByOtherDownload

                  return (
                    <TouchableOpacity
                      key={model.id}
                      style={[
                        styles.modelRow,
                        { borderColor: theme.border },
                        isSelected && styles.modelRowSelected,
                        rowDisabled && styles.modelRowDisabled,
                      ]}
                      onPress={() => !rowDisabled && updateAiSettings({ selectedModelId: model.id })}
                      disabled={rowDisabled}
                    >
                      <View style={styles.modelRowContent}>
                        <View style={styles.modelRowLeft}>
                          <View style={[styles.radioCircle, isSelected && { borderColor: colors.primary }]}>
                            {isSelected && <View style={styles.radioFill} />}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.modelName, { color: theme.text }]}>
                              {model.displayName}
                            </Text>
                            <Text style={[styles.modelNote, { color: theme.textMuted }]}>
                              {model.notes}
                              {sizeLabel ? `  •  ${sizeLabel}` : ''}
                            </Text>
                            {!modelRamGate.ok && (
                              <Text style={[styles.modelGateWarning, { color: colors.redSecondary }]}>
                                ⚠ {modelRamGate.reason}
                              </Text>
                            )}
                          </View>
                        </View>

                        <View style={styles.modelStatus}>
                          {isActive && (
                            <View style={[styles.badge, styles.badgeActive]}>
                              <Text style={styles.badgeTextActive}>Active</Text>
                            </View>
                          )}
                          {isDownloading && (
                            <View style={styles.downloadProgressRow}>
                              <Text style={[styles.modelStatusText, { color: theme.textMuted }]}>
                                {Math.round(progress * 100)}%
                              </Text>
                              <TouchableOpacity
                                onPress={() => cancelDownload(model.id)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              >
                                <Text style={styles.cancelDownloadText}>Cancel</Text>
                              </TouchableOpacity>
                            </View>
                          )}
                          {isPending && (
                            <Text style={[styles.modelStatusText, { color: theme.textMuted }]}>
                              Loading...
                            </Text>
                          )}
                          {!isActive && !isDownloading && !isPending && (
                            <View style={[
                              styles.badge,
                              isDownloadedLocally ? styles.badgeDownloaded : styles.badgeNotDownloaded,
                            ]}>
                              <Text style={[
                                styles.badgeText,
                                isDownloadedLocally ? styles.badgeTextDownloaded : styles.badgeTextNotDownloaded,
                              ]}>
                                {isDownloadedLocally ? 'Downloaded' : 'Not downloaded'}
                              </Text>
                            </View>
                          )}
                        </View>

                        {canDelete && (
                          <TouchableOpacity
                            style={styles.modelDeleteButton}
                            onPress={() => handleDeleteModel(model)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Text style={styles.modelDeleteButtonText}>Delete</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </TouchableOpacity>
                  )
                })}

                {/* Output language */}
                <Text style={[styles.label, styles.modelLabel, { color: theme.textMuted }]}>
                  Summary Language
                </Text>
                <View style={styles.languageOptions}>
                  {OUTPUT_LANGUAGES.map((lang) => {
                    const isActive = (aiSettings.outputLanguage ?? 'ja') === lang.code
                    return (
                      <TouchableOpacity
                        key={lang.code}
                        style={[
                          styles.languageButton,
                          { borderColor: theme.border },
                          isActive && styles.languageButtonActive,
                        ]}
                        onPress={() => updateAiSettings({ outputLanguage: lang.code })}
                      >
                        <Text style={[
                          styles.languageButtonText,
                          { color: theme.text },
                          isActive && styles.languageButtonTextActive,
                        ]}>
                          {lang.nativeLabel}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>

                {/* Download button — only shown before user initiates download */}
                {!aiSettings.downloadEnabled && !llm.isReady && (
                  <TouchableOpacity
                    style={[styles.downloadButton, { borderColor: colors.primary }]}
                    onPress={() => updateAiSettings({ downloadEnabled: true })}
                  >
                    <Text style={[styles.downloadButtonText, { color: colors.primary }]}>
                      Download Model
                    </Text>
                  </TouchableOpacity>
                )}

                <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                  {aiSettings.downloadEnabled
                    ? 'Once downloaded, AI summaries are available on any article page.'
                    : 'Tap "Download Model" to begin. Wi-Fi recommended. Download may take several minutes.'}
                </Text>
              </>
            )}
          </View>
        </View>

        {/* Benchmark — compare models on a fixed prompt set */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Benchmark</Text>
          <TouchableOpacity
            style={[styles.card, styles.navRow, { backgroundColor: theme.card }]}
            onPress={() => navigation.navigate('Benchmark')}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleLabel, { color: theme.text }]}>Model Benchmark</Text>
              <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                Compare cold load, TTFT, and decode speed across downloaded models
              </Text>
            </View>
            <Text style={[styles.navChevron, { color: theme.textMuted }]}>›</Text>
          </TouchableOpacity>
        </View>

        {/* Translation Engine — Hy-MT2 (llama.rn, opt-in) */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Translation</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={[styles.toggleLabel, { color: theme.text }]}>
                  Specialized Translation Model
                </Text>
                <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                  Hy-MT2 1.8B (1.13 GB) — translates full articles with better
                  paragraph structure and detail than the general LFM2.5 model.
                </Text>
              </View>
              <Switch
                // Show ON while downloading so the tap visibly took effect;
                // the engine itself only switches once the download finishes.
                value={aiSettings.translationEngine === 'hy-mt2' || hyMt2Downloading}
                onValueChange={handleToggleHyMt2}
                disabled={hyMt2Downloading || !ramGate.ok}
                trackColor={{ false: '#767577', true: colors.primary }}
                thumbColor={aiSettings.translationEngine === 'hy-mt2' || hyMt2Downloading ? colors.white : '#f4f3f4'}
              />
            </View>

            {!ramGate.ok && (
              <Text style={[styles.modelHint, { color: colors.redSecondary, marginTop: 8 }]}>
                ⚠ {ramGate.reason}
              </Text>
            )}

            {hyMt2Downloading && (
              <View style={{ marginTop: 12 }}>
                <Text style={[styles.hyMt2DlLabel, { color: theme.text }]}>
                  Downloading Hy-MT2… {Math.round(hyMt2DlProgress * 100)}%
                </Text>
                <View style={[styles.hyMt2DlTrack, { backgroundColor: theme.border }]}>
                  <View style={[styles.hyMt2DlFill, { width: `${Math.round(hyMt2DlProgress * 100)}%` }]} />
                </View>
                <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                  Translation switches to Hy-MT2 automatically when the download
                  finishes.
                </Text>
              </View>
            )}

            {ramGate.ok && hyMt2Status.downloaded && !hyMt2Downloading && (
              <View style={styles.hyMt2InfoRow}>
                <Text style={[styles.modelHint, { color: theme.textMuted, marginTop: 0, fontStyle: 'normal' }]}>
                  Downloaded · {formatBytes(hyMt2Status.bytes)}
                </Text>
                <TouchableOpacity
                  onPress={handleDeleteHyMt2}
                  style={styles.hyMt2DeleteButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.hyMt2DeleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}

            {ramGate.ok && !hyMt2Status.downloaded && !hyMt2Downloading && (
              <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                Turn on to download (Wi-Fi recommended; ~1.13 GB). Falls back to
                LFM2.5 if turned off.
              </Text>
            )}
          </View>
        </View>

        {/* Article checks — d1 2B decision model (llama.rn, opt-in) */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Article Checks</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <Text style={[styles.toggleLabel, { color: theme.text }]}>Highlight Topics</Text>
            <Text style={[styles.toggleDescription, { color: theme.textMuted, marginBottom: 10 }]}>
              Unread articles about these topics get a chip in the list. Pick up
              to {MAX_HIGHLIGHT_TOPICS}.
            </Text>
            {[
              { title: null, topics: HIGHLIGHT_TOPICS },
              { title: 'From your feeds', topics: suggestedTopics.map((t) => suggestedTopic(t.label)) },
            ].map((group) => (group.topics.length === 0 ? null : (
              <View key={group.title ?? 'fixed'}>
                {group.title && (
                  <Text style={[styles.toggleDescription, { color: theme.textMuted, marginTop: 12, marginBottom: 8 }]}>
                    {group.title}
                  </Text>
                )}
                <View style={styles.languageOptions}>
                  {group.topics.map((topic) => {
                    const isActive = selectedTopics.includes(topic.key)
                    return (
                      <TouchableOpacity
                        key={topic.key}
                        style={[
                          styles.languageButton,
                          { borderColor: theme.border },
                          isActive && styles.languageButtonActive,
                        ]}
                        onPress={() => toggleTopic(topic.key)}
                        disabled={d1Downloading}
                        accessibilityState={{ selected: isActive }}
                      >
                        <Text style={[
                          styles.languageButtonText,
                          { color: theme.text },
                          isActive && styles.languageButtonTextActive,
                        ]}>
                          {topic.label}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
              </View>
            )))}

            <TouchableOpacity
              style={[styles.suggestButton, { borderColor: llm.isReady ? colors.primary : theme.border }]}
              onPress={suggestTopics}
              disabled={!llm.isReady || suggesting}
            >
              <Text style={[styles.suggestButtonText, { color: llm.isReady ? colors.primary : theme.textMuted }]}>
                {suggesting ? 'Suggesting…' : suggestedTopics.length > 0 ? 'Suggest Again' : 'Suggest Topics from My Feeds'}
              </Text>
            </TouchableOpacity>
            <Text style={[styles.modelHint, { color: theme.textMuted }]}>
              {llm.isReady
                ? 'The summary model reads your recent article titles and names the topics that come up often.'
                : 'Turn on AI Summary and download a model to get topics from your feeds.'}
            </Text>

            <View style={[styles.toggleRow, { marginTop: 16 }]}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={[styles.toggleLabel, { color: theme.text }]}>
                  Check Chat Questions
                </Text>
                <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                  Before answering in article chat, check that the article
                  covers the question; if not, say so instead of guessing.
                  Adds a few seconds to each answer.
                </Text>
              </View>
              <Switch
                value={!!aiSettings.chatGuardEnabled}
                onValueChange={handleToggleGuard}
                disabled={d1Downloading}
                trackColor={{ false: '#767577', true: colors.primary }}
                thumbColor={aiSettings.chatGuardEnabled ? colors.white : '#f4f3f4'}
              />
            </View>

            {!d1Gate.ok && (
              <Text style={[styles.modelHint, { color: colors.redSecondary, marginTop: 8 }]}>
                ⚠ {d1Gate.reason}
              </Text>
            )}

            {d1Downloading && (
              <View style={{ marginTop: 12 }}>
                <Text style={[styles.hyMt2DlLabel, { color: theme.text }]}>
                  Downloading… {Math.round(d1DlProgress * 100)}%
                </Text>
                <View style={[styles.hyMt2DlTrack, { backgroundColor: theme.border }]}>
                  <View style={[styles.hyMt2DlFill, { width: `${Math.round(d1DlProgress * 100)}%` }]} />
                </View>
              </View>
            )}

            {d1Status.downloaded && !d1Downloading && (
              <View style={styles.hyMt2InfoRow}>
                <Text style={[styles.modelHint, { color: theme.textMuted, marginTop: 0, fontStyle: 'normal' }]}>
                  LFM d1 2B · Downloaded · {formatBytes(d1Status.bytes)}
                </Text>
                <TouchableOpacity
                  onPress={handleDeleteD1}
                  style={styles.hyMt2DeleteButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.hyMt2DeleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}

            {d1Gate.ok && !d1Status.downloaded && !d1Downloading && (
              <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                Picking a topic or turning on the check downloads the decision
                model (Wi-Fi recommended; ~1.1 GB).
              </Text>
            )}
          </View>
        </View>

        {/* "For you" marks — bge-m3 embeddings (llama.rn, opt-in) */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Recommendations</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <View style={styles.toggleRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={[styles.toggleLabel, { color: theme.text }]}>
                  Similar to Favorites
                </Text>
                <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                  Marks new articles that are close to your favorites with
                  "For you". Runs on this device; needs 3 or more favorites.
                </Text>
              </View>
              <Switch
                value={!!aiSettings.similarEnabled || similarDownloading}
                onValueChange={handleToggleSimilar}
                disabled={similarDownloading}
                trackColor={{ false: '#767577', true: colors.primary }}
                thumbColor={aiSettings.similarEnabled || similarDownloading ? colors.white : '#f4f3f4'}
              />
            </View>

            {similarDownloading && (
              <View style={{ marginTop: 12 }}>
                <Text style={[styles.hyMt2DlLabel, { color: theme.text }]}>
                  Downloading… {Math.round(similarDlProgress * 100)}%
                </Text>
                <View style={[styles.hyMt2DlTrack, { backgroundColor: theme.border }]}>
                  <View style={[styles.hyMt2DlFill, { width: `${Math.round(similarDlProgress * 100)}%` }]} />
                </View>
              </View>
            )}

            {similarStatus.downloaded && !similarDownloading && (
              <View style={styles.hyMt2InfoRow}>
                <Text style={[styles.modelHint, { color: theme.textMuted, marginTop: 0, fontStyle: 'normal' }]}>
                  bge-m3 · Downloaded · {formatBytes(similarStatus.bytes)}
                </Text>
                <TouchableOpacity
                  onPress={handleDeleteSimilar}
                  style={styles.hyMt2DeleteButton}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Text style={styles.hyMt2DeleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}

            {!similarStatus.downloaded && !similarDownloading && (
              <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                Turn on to download the model (Wi-Fi recommended; ~0.44 GB).
              </Text>
            )}
          </View>
        </View>

        {/* TTS: uncomment to re-enable Read Aloud section
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.textMuted }]}>Read Aloud (TTS)</Text>
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <View style={styles.toggleRow}>
              <View>
                <Text style={[styles.toggleLabel, { color: theme.text }]}>Read Aloud</Text>
                <Text style={[styles.toggleDescription, { color: theme.textMuted }]}>
                  Listen to AI summaries using on-device TTS
                </Text>
              </View>
              <Switch
                value={aiSettings.ttsEnabled}
                onValueChange={(v) => updateAiSettings({ ttsEnabled: v })}
                trackColor={{ false: '#767577', true: colors.primary }}
                thumbColor={aiSettings.ttsEnabled ? colors.white : '#f4f3f4'}
              />
            </View>

            {aiSettings.ttsEnabled && (
              <>
                <Text style={[styles.label, styles.modelLabel, { color: theme.textMuted }]}>
                  Voice
                </Text>
                {TTS_VOICE_OPTIONS.map((voice) => {
                  const isSelected = (aiSettings.ttsVoiceId ?? 'af_heart') === voice.id
                  const isDownloadedLocally = (aiSettings.ttsDownloadedVoiceIds ?? []).includes(voice.id)
                  const isActive = isSelected && tts.isReady
                  const progress = isSelected ? tts.downloadProgress : 0
                  const isDownloading = isSelected && aiSettings.ttsDownloadEnabled && progress > 0 && progress < 1
                  const isPending = isSelected && aiSettings.ttsDownloadEnabled && !isActive && !isDownloading

                  return (
                    <TouchableOpacity
                      key={voice.id}
                      style={[
                        styles.modelRow,
                        { borderColor: theme.border },
                        isSelected && styles.modelRowSelected,
                      ]}
                      onPress={() => updateAiSettings({ ttsVoiceId: voice.id })}
                    >
                      <View style={styles.modelRowContent}>
                        <View style={styles.modelRowLeft}>
                          <View style={[styles.radioCircle, isSelected && { borderColor: colors.primary }]}>
                            {isSelected && <View style={styles.radioFill} />}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.modelName, { color: theme.text }]}>{voice.label}</Text>
                            <Text style={[styles.modelNote, { color: theme.textMuted }]}>{voice.accent}</Text>
                          </View>
                        </View>

                        <View style={styles.modelStatus}>
                          {isActive && (
                            <View style={[styles.badge, styles.badgeActive]}>
                              <Text style={styles.badgeTextActive}>Active</Text>
                            </View>
                          )}
                          {isDownloading && (
                            <Text style={[styles.modelStatusText, { color: theme.textMuted }]}>
                              {Math.round(progress * 100)}%
                            </Text>
                          )}
                          {isPending && (
                            <Text style={[styles.modelStatusText, { color: theme.textMuted }]}>
                              Loading...
                            </Text>
                          )}
                          {!isActive && !isDownloading && !isPending && (
                            <View style={[
                              styles.badge,
                              isDownloadedLocally ? styles.badgeDownloaded : styles.badgeNotDownloaded,
                            ]}>
                              <Text style={[
                                styles.badgeText,
                                isDownloadedLocally ? styles.badgeTextDownloaded : styles.badgeTextNotDownloaded,
                              ]}>
                                {isDownloadedLocally ? 'Downloaded' : 'Not downloaded'}
                              </Text>
                            </View>
                          )}
                        </View>
                      </View>
                    </TouchableOpacity>
                  )
                })}

                {!aiSettings.ttsDownloadEnabled && !tts.isReady && (
                  <TouchableOpacity
                    style={[styles.downloadButton, { borderColor: colors.primary }]}
                    onPress={() => updateAiSettings({ ttsDownloadEnabled: true })}
                  >
                    <Text style={[styles.downloadButtonText, { color: colors.primary }]}>
                      Download Voice
                    </Text>
                  </TouchableOpacity>
                )}

                <Text style={[styles.modelHint, { color: theme.textMuted }]}>
                  {aiSettings.ttsDownloadEnabled
                    ? 'Read Aloud is available on English summaries.'
                    : 'Tap "Download Voice" to begin. Works with English output only. Wi-Fi recommended.'}
                </Text>
              </>
            )}
          </View>
        </View>
        */}
      </ScrollView>

      <Spinner
        visible={isLoading}
        overlayColor={colors.loadingSpinnerColor}
      />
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
  sectionTitle: {
    fontSize: fontSize.normal,
    fontWeight: '600',
    color: colors.gray,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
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
  label: { fontSize: fontSize.small, color: colors.gray, marginBottom: 4 },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toggleLabel: {
    fontSize: fontSize.normal,
    fontWeight: '600',
    color: colors.black,
  },
  toggleDescription: {
    fontSize: fontSize.small,
    color: colors.gray,
    marginTop: 4,
  },
  modelLabel: { marginTop: 16, marginBottom: 8 },
  modelRow: {
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 8,
    padding: 12,
  },
  modelRowSelected: { borderColor: colors.primary },
  modelRowDisabled: { opacity: 0.5 },
  downloadProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cancelDownloadText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.redSecondary,
  },
  modelGateWarning: {
    fontSize: fontSize.small,
    fontWeight: '500',
    marginTop: 4,
  },
  modelRowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modelRowLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    gap: 10,
  },
  radioCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.gray,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  radioFill: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  modelName: { fontSize: fontSize.normal, fontWeight: '500', marginBottom: 2 },
  modelNote: { fontSize: fontSize.small, lineHeight: 18, maxWidth: 220 },
  modelStatus: { alignItems: 'flex-end', marginLeft: 8 },
  modelDeleteButton: {
    marginLeft: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.redSecondary,
  },
  modelDeleteButtonText: { fontSize: 11, fontWeight: '600', color: colors.redSecondary },
  modelStatusText: { fontSize: fontSize.small, fontWeight: '600' },
  modelHint: {
    fontSize: fontSize.small,
    lineHeight: 18,
    marginTop: 8,
    fontStyle: 'italic',
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  badgeActive: { backgroundColor: colors.primary },
  badgeDownloaded: { backgroundColor: 'rgba(0,180,0,0.12)' },
  badgeNotDownloaded: { backgroundColor: 'rgba(128,128,128,0.12)' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  badgeTextActive: { color: colors.white, fontSize: 11, fontWeight: '600' },
  badgeTextDownloaded: { color: '#00aa00' },
  badgeTextNotDownloaded: { color: colors.gray },
  languageOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  languageButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  suggestButton: {
    marginTop: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
  },
  suggestButtonText: { fontSize: fontSize.small, fontWeight: '600' },
  languageButtonActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  languageButtonText: { fontSize: fontSize.small, fontWeight: '500' },
  languageButtonTextActive: { color: colors.white },
  downloadButton: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  downloadButtonText: { fontSize: fontSize.normal, fontWeight: '600' },
  hyMt2DlLabel: {
    fontSize: fontSize.small,
    fontWeight: '600',
    marginBottom: 6,
  },
  hyMt2DlTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  hyMt2DlFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  hyMt2InfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  hyMt2DeleteButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.redSecondary,
  },
  hyMt2DeleteText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.redSecondary,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  navChevron: {
    fontSize: fontSize.xLarge,
    marginLeft: 8,
  },
})
