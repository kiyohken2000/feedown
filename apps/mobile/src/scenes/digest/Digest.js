// #29 Today's digest: the latest articles grouped by topic, each topic
// summarized in 2-3 lines.
//   1. d1 2B sorts each article into a topic (cached per article, so only new
//      articles are sorted)
//   2. the selected generation model summarizes each topic from its articles
//      only (cached until the article set, model or language changes)
// Articles that fit no topic are listed under "Other" without a summary.

import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { colors, fontSize, getThemeColors } from '../../theme'
import { useTheme } from '../../contexts/ThemeContext'
import { useAi } from '../../contexts/AiContext'
import { FeedsContext } from '../../contexts/FeedsContext'
import ScreenTemplate from '../../components/ScreenTemplate'
import { D1_2B_MODEL } from '../../ai/llama/models'
import { contextParamsFor, prepareClassifier } from '../../ai/llama/classifiers'
import { stripThinkTags } from '../../ai/jsonOutput'
import {
  DIGEST_QUESTION,
  digestKey,
  digestStateOf,
  groupDigest,
  recentArticles,
  shouldSummarize,
  topicSummaryMessages,
} from '../../ai/decision/digest'
import {
  loadDigestTopics,
  loadLastDigest,
  saveDigestTopics,
  saveLastDigest,
} from '../../ai/decision/digestStore'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export default function Digest() {
  const navigation = useNavigation()
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const ai = useAi()
  const aiRef = useRef(ai)
  aiRef.current = ai
  const { articles } = useContext(FeedsContext)

  const recent = useMemo(() => recentArticles(articles), [articles])
  const [assignments, setAssignments] = useState(null)
  const [summaries, setSummaries] = useState({})
  const [generatedAt, setGeneratedAt] = useState(null)
  const [phase, setPhase] = useState('idle') // idle | sorting | summarizing | done | error
  const [progress, setProgress] = useState('')
  const [currentKey, setCurrentKey] = useState(null)
  const [error, setError] = useState(null)
  const stopRef = useRef(false)

  const ready = ai.settings.enabled && ai.settings.downloadEnabled && ai.settings.d1Downloaded
  const language = ai.settings.outputLanguage ?? 'ja'
  const groups = useMemo(
    () => (assignments ? groupDigest(recent, assignments) : { topics: [], other: [] }),
    [recent, assignments],
  )

  const waitFor = useCallback(async (cond, timeoutMs) => {
    const start = Date.now()
    while (!cond()) {
      if (stopRef.current) throw new Error('stopped')
      if (Date.now() - start > timeoutMs) throw new Error('The summary model did not load in time')
      await sleep(200)
    }
  }, [])

  // Step 1: sort the articles not sorted yet
  const sortArticles = useCallback(async () => {
    const cached = await loadDigestTopics(D1_2B_MODEL.id)
    const missing = recent.filter((a) => !cached[a.id])
    if (missing.length > 0) {
      setPhase('sorting')
      await aiRef.current.runWithLlamaRn({
        model: D1_2B_MODEL,
        contextParams: contextParamsFor(D1_2B_MODEL),
        onSession: async (ctx) => {
          await prepareClassifier(ctx, D1_2B_MODEL)
          for (let i = 0; i < missing.length; i++) {
            if (stopRef.current) return
            setProgress(`Sorting articles into topics… ${i + 1}/${missing.length}`)
            const res = await ctx.decide({
              state: digestStateOf(missing[i]),
              questions: { topic: DIGEST_QUESTION },
            })
            const key = res?.answers?.topic?.choice
            if (key) cached[missing[i].id] = key
          }
        },
      })
      await saveDigestTopics(D1_2B_MODEL.id, cached)
    }
    setAssignments({ ...cached })
    return cached
  }, [recent])

  // Step 2: summarize each topic with the generation model
  const summarize = useCallback(async (sorted, { force = false } = {}) => {
    const topics = groupDigest(recent, sorted).topics.filter(shouldSummarize)
    const modelId = aiRef.current.selectedModel?.id ?? 'unknown'
    const key = digestKey(recent, modelId, language)
    const last = await loadLastDigest()
    if (!force && last?.key === key) {
      setSummaries(last.summaries ?? {})
      setGeneratedAt(last.generatedAt)
      return
    }
    setPhase('summarizing')
    setSummaries({})
    setProgress('Loading the summary model…')
    // The d1 session suspended it; it reloads on its own
    await waitFor(() => aiRef.current.llm.isReady && !aiRef.current.llamaActive, 3 * 60 * 1000)
    const out = {}
    for (let i = 0; i < topics.length; i++) {
      if (stopRef.current) return
      const topic = topics[i]
      setProgress(`Summarizing ${topic.label} (${i + 1}/${topics.length})…`)
      setCurrentKey(topic.key)
      const llm = aiRef.current.llm
      llm.configure({ generationConfig: { temperature: 0.3, topP: 0.6, maxNewTokens: 220 } })
      const text = await llm.generate(topicSummaryMessages(topic, language))
      out[topic.key] = stripThinkTags(text ?? '').trim()
      setSummaries({ ...out })
    }
    setCurrentKey(null)
    const at = new Date().toISOString()
    setGeneratedAt(at)
    await saveLastDigest({ key, generatedAt: at, summaries: out })
  }, [recent, language, waitFor])

  const run = useCallback(async ({ force = false } = {}) => {
    if (!ready || recent.length === 0) return
    stopRef.current = false
    setError(null)
    try {
      const sorted = await sortArticles()
      if (stopRef.current) return
      await summarize(sorted, { force })
      if (!stopRef.current) setPhase('done')
    } catch (e) {
      if (stopRef.current) return
      console.warn('[digest] failed:', e?.message ?? e)
      setError(e?.message ?? String(e))
      setPhase('error')
    } finally {
      setProgress('')
      setCurrentKey(null)
    }
  }, [ready, recent.length, sortArticles, summarize])

  useEffect(() => {
    run()
    return () => {
      // Leaving stops the work; a generation in flight is interrupted
      stopRef.current = true
      try {
        aiRef.current.llm.interrupt()
      } catch {
        /* not generating */
      }
    }
    // Once per visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const busy = phase === 'sorting' || phase === 'summarizing'
  const openArticle = (article) => navigation.navigate('ArticleDetail', { article })

  const renderTitles = (list) => list.map((a) => (
    <TouchableOpacity key={a.id} onPress={() => openArticle(a)} style={styles.titleRow}>
      <Text style={[styles.bullet, { color: theme.textMuted }]}>•</Text>
      <Text style={[styles.articleTitle, { color: theme.text }]} numberOfLines={2}>{a.title}</Text>
    </TouchableOpacity>
  ))

  return (
    <ScreenTemplate>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.title, { color: theme.text }]}>Today's Digest</Text>
        <TouchableOpacity
          onPress={() => run({ force: true })}
          disabled={busy || !ready}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={[styles.regenerate, { color: busy || !ready ? theme.textMuted : colors.primary }]}>Regenerate</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {!ready && (
          <Text style={[styles.note, { color: theme.textMuted }]}>
            The digest needs AI Summary turned on with a model downloaded, and the
            decision model for Article Checks (pick a Highlight Topic or turn on
            Check Chat Questions in AI Settings).
          </Text>
        )}
        {ready && (
          <Text style={[styles.note, { color: theme.textMuted }]}>
            The latest {recent.length} articles by topic, summarized on this device.
            {generatedAt ? ` Made ${new Date(generatedAt).toLocaleString()}.` : ''}
          </Text>
        )}
        {busy && (
          <View style={styles.progressRow}>
            <ActivityIndicator size="small" color={colors.primary} />
            <Text style={[styles.progressText, { color: theme.text }]}>{progress}</Text>
          </View>
        )}
        {!!error && <Text style={[styles.error]}>{error}</Text>}

        {groups.topics.map((topic) => {
          const text = summaries[topic.key]
          const streaming = currentKey === topic.key
          return (
            <View key={topic.key} style={[styles.card, { backgroundColor: theme.card }]}>
              <View style={styles.topicRow}>
                <Text style={styles.topicLabel}>{topic.label}</Text>
                <Text style={[styles.count, { color: theme.textMuted }]}>{topic.articles.length}</Text>
              </View>
              {text ? (
                <Text style={[styles.summary, { color: theme.text }]} selectable>{text}</Text>
              ) : streaming ? (
                <Text style={[styles.summary, { color: theme.textMuted }]}>
                  {stripThinkTags(ai.llm.response ?? '') || 'Writing…'}
                </Text>
              ) : null}
              <View style={styles.titles}>{renderTitles(topic.articles)}</View>
            </View>
          )
        })}

        {groups.other.length > 0 && (
          <View style={[styles.card, { backgroundColor: theme.card }]}>
            <View style={styles.topicRow}>
              <Text style={[styles.topicLabel, { color: theme.textMuted }]}>Other</Text>
              <Text style={[styles.count, { color: theme.textMuted }]}>{groups.other.length}</Text>
            </View>
            <View style={styles.titles}>{renderTitles(groups.other)}</View>
          </View>
        )}
      </ScrollView>
    </ScreenTemplate>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  backText: { color: colors.primary, fontSize: fontSize.middle, fontWeight: '600' },
  title: { fontSize: fontSize.large, fontWeight: 'bold' },
  regenerate: { fontSize: fontSize.middle, fontWeight: '600' },
  content: { padding: 12, paddingBottom: 60 },
  note: { fontSize: fontSize.small, lineHeight: 18, marginBottom: 10, paddingHorizontal: 4 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingHorizontal: 4 },
  progressText: { fontSize: fontSize.small },
  error: { color: colors.redSecondary, fontSize: fontSize.small, marginBottom: 10, paddingHorizontal: 4 },
  card: { borderRadius: 12, padding: 14, marginBottom: 12 },
  topicRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  topicLabel: { color: colors.primary, fontSize: fontSize.middle, fontWeight: '700' },
  count: { fontSize: fontSize.small },
  summary: { fontSize: fontSize.middle, lineHeight: 21, marginBottom: 8 },
  titles: { gap: 4 },
  titleRow: { flexDirection: 'row', gap: 6 },
  bullet: { fontSize: fontSize.small, lineHeight: 18 },
  articleTitle: { flex: 1, fontSize: fontSize.small, lineHeight: 18 },
})
