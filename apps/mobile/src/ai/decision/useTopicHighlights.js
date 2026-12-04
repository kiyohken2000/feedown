// #25: judge unread articles against the picked topics with d1 2B, in the
// background while the article list is on screen. Returns
// Map articleId → [topic labels] for the articles that match.
//
// The session is a background llama.rn session: it suspends executorch while
// it runs, so it starts only when nothing else uses the AI, stops when the
// list loses focus (the user opened an article), and gives way to any
// foreground request (translation, the chat guard).

import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { useAi } from '../../contexts/AiContext'
import { FeedsContext } from '../../contexts/FeedsContext'
import { D1_2B_MODEL } from '../llama/models'
import { contextParamsFor, prepareClassifier } from '../llama/classifiers'
import { loadTopicScores, saveTopicScores } from './topicStore'
import {
  activeTopicKeys,
  matchedTopicLabels,
  topicQuestions,
  topicScores,
  topicStateOf,
} from './topics'

const MODEL = D1_2B_MODEL
// Let the list settle and executorch finish loading before taking the GPU
const DEBOUNCE_MS = 2000
// Articles per session; the rest wait for the next one
const MAX_PER_SESSION = 60

export function useTopicHighlights(articles) {
  const { settings, llamaActive, llm, runWithLlamaRn, stopBackgroundLlama } = useAi()
  const { readArticles } = useContext(FeedsContext)
  const isFocused = useIsFocused()
  const suggested = settings.suggestedTopics ?? []
  const keys = activeTopicKeys(settings.highlightTopics, suggested)
  const keysKey = keys.join(',')
  const enabled = !!settings.d1Downloaded && keys.length > 0
  const [scores, setScores] = useState(null)
  const [pass, setPass] = useState(0)
  const scoresRef = useRef(null)
  const runningRef = useRef(false)

  // Load the cache once enabled
  useEffect(() => {
    if (!enabled || scoresRef.current) return
    loadTopicScores(MODEL.id).then((loaded) => {
      scoresRef.current = loaded
      setScores({ ...loaded })
    })
  }, [enabled])

  // Leaving the list (opening an article) ends the background session
  useEffect(() => {
    if (!isFocused) stopBackgroundLlama()
  }, [isFocused, stopBackgroundLlama])

  const articleKey = articles.map((a) => a.id).join(',')

  useEffect(() => {
    if (!enabled || !isFocused || !scores || llamaActive || llm.isGenerating) return undefined
    const timer = setTimeout(async () => {
      if (runningRef.current || AppState.currentState !== 'active') return
      const cache = scoresRef.current
      const missingKeys = (id) => keys.filter((k) => !Number.isFinite(cache[id]?.[k]))
      const pending = articles.filter((a) => !readArticles.has(a.id) && missingKeys(a.id).length > 0)
      if (pending.length === 0) return
      const batch = pending.slice(0, MAX_PER_SESSION)

      runningRef.current = true
      let judged = 0
      try {
        await runWithLlamaRn({
          model: MODEL,
          background: true,
          contextParams: contextParamsFor(MODEL),
          onSession: async (ctx, { shouldStop }) => {
            await prepareClassifier(ctx, MODEL)
            for (const article of batch) {
              if (shouldStop()) break
              const ask = missingKeys(article.id)
              const res = await ctx.decide({ state: topicStateOf(article), questions: topicQuestions(ask, suggested) })
              cache[article.id] = { ...cache[article.id], ...topicScores(res?.answers, ask) }
              judged += 1
              // Show matches as they come in
              setScores({ ...cache })
            }
          },
        })
      } catch (e) {
        // Another session took the model first; try again on the next change
        console.warn('[topics] judging skipped:', e?.message ?? e)
      } finally {
        runningRef.current = false
      }
      if (judged > 0) {
        console.log(`[topics] judged ${judged} of ${pending.length} pending`)
        await saveTopicScores(MODEL.id, cache, articles.map((a) => a.id))
        if (pending.length > judged) setPass((p) => p + 1)
      }
    }, DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // articleKey / keysKey stand for the lists' contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isFocused, scores === null, articleKey, keysKey, llamaActive, llm.isGenerating, pass])

  return useMemo(() => {
    const map = new Map()
    if (!enabled || !scores) return map
    for (const a of articles) {
      const labels = matchedTopicLabels(scores[a.id], keys, suggested)
      if (labels.length > 0) map.set(a.id, labels)
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, scores, articleKey, keysKey])
}
