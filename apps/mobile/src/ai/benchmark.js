// User-facing benchmark: how fast the models the app uses run on this device.
// Layout and scoring follow Ember (kiyohken2000/5ch-browser-template,
// scenes/settings/AiBenchmark.js). Each model is measured on what the app
// uses it for, with one fixed input so devices can be compared:
//   generation  — summarize a fixed Japanese text (load, first word, speeds)
//   translation — translate a fixed English paragraph (Hy-MT2)
//   decision    — the 20 chat-guard items (d1 2B): time per item, correct
//   embedding   — embed 20 article texts (bge-m3, CPU as in the app)
// The research benches live in ai/lab/ (Benchmark Lab).

import { useCallback, useEffect, useRef, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useAi } from '../contexts/AiContext'
import { FEEDOWN_LLM_MODELS } from './models'
import {
  BGE_M3_EMBEDDING_MODEL,
  D1_2B_MODEL,
  HY_MT2_SAMPLING,
  HY_MT2_TRANSLATION_MODEL,
  canRunOnDevice,
} from './llama/models'
import { getModelStatus } from './llama/download'
import { classify, contextParamsFor, prepareClassifier } from './llama/classifiers'
import { GUARD_FIXTURES, NEW_ARTICLES, articleText } from './llama/benchFixtures'
import { embedTexts, stopEmbedding } from './similar/embedder'

const STORAGE_KEY = '@feedown_benchmark_v2'

// ~1,000 characters of Japanese news, the same for every generation model
const SUMMARY_SOURCE = NEW_ARTICLES.slice(0, 15).map((a) => `${a.title}。${a.summary}`).join('\n')
const SUMMARY_MESSAGES = [
  { role: 'user', content: `次のニュースの一覧を、日本語で3文に要約してください。\n\n${SUMMARY_SOURCE}` },
]
const SUMMARY_MAX_TOKENS = 200

const TRANSLATION_TEXT =
  'A university research team announced that its new battery prototype kept 92 percent of its design capacity after 1,500 charge cycles, ' +
  'roughly twice the lifespan of comparable commercial cells. The team plans to publish a peer-reviewed paper later this year ' +
  'and is negotiating technology licenses with two manufacturers for use in consumer electronics.'
const TRANSLATION_MAX_TOKENS = 200

const EMBEDDING_TEXTS = NEW_ARTICLES.slice(0, 20).map(articleText)

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const round1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null)

// ---- What can be measured on this device -------------------------------------

// [{ id, name, kind, sizeBytes, model }] — only models already on the device
export async function listInstalledModels(settings, getModelSize) {
  const rows = []
  for (const m of FEEDOWN_LLM_MODELS) {
    if (!(settings.downloadedModelIds ?? []).includes(m.id) || !canRunOnDevice(m).ok) continue
    rows.push({ id: m.id, name: m.displayName, kind: 'generation', sizeBytes: await getModelSize(m.id), model: m })
  }
  const llamaRows = [
    { model: HY_MT2_TRANSLATION_MODEL, kind: 'translation' },
    { model: D1_2B_MODEL, kind: 'decision' },
    { model: BGE_M3_EMBEDDING_MODEL, kind: 'embedding' },
  ]
  for (const { model, kind } of llamaRows) {
    const status = await getModelStatus(model)
    if (status.downloaded) {
      rows.push({ id: model.id, name: model.displayName, kind, sizeBytes: status.bytes, model })
    }
  }
  return rows
}

export const KIND_LABELS = {
  generation: 'Summary & chat',
  translation: 'Translation',
  decision: 'Article checks',
  embedding: 'For you',
}

export async function loadBenchmarkResults() {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export async function saveBenchmarkResults(results) {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(results))
  } catch (e) {
    console.warn('[benchmark] saving results failed:', e?.message ?? e)
  }
}

// ---- Runner -------------------------------------------------------------------

export function useModelBenchmark() {
  const ai = useAi()
  const aiRef = useRef(ai)
  aiRef.current = ai
  const stopRef = useRef(false)
  // First streamed token of the generation run (the response grows)
  const genRef = useRef(null)
  const llamaCtxRef = useRef(null)
  const [phase, setPhase] = useState('')

  useEffect(() => {
    const g = genRef.current
    if (g && g.firstAt === null && ai.llm.response) g.firstAt = now()
  }, [ai.llm.response])

  const waitFor = useCallback(async (cond, timeoutMs) => {
    const start = Date.now()
    while (!cond()) {
      if (stopRef.current) throw new Error('stopped')
      if (Date.now() - start > timeoutMs) throw new Error('timed out')
      await sleep(100)
    }
  }, [])

  // Generation runs on the app's own LLM (executorch or llama.rn), so the
  // numbers match what summaries and chat feel like
  const measureGeneration = useCallback(async (row, result) => {
    const { llm, selectedModel } = aiRef.current
    if (selectedModel?.id !== row.id || !llm.isReady) {
      setPhase(`${row.name}: loading`)
      const start = now()
      await aiRef.current.updateSettings({ selectedModelId: row.id, downloadEnabled: true })
      // Let the previous model unload before waiting for this one
      await sleep(300)
      await waitFor(
        () => aiRef.current.selectedModel?.id === row.id && aiRef.current.llm.isReady,
        5 * 60 * 1000,
      )
      result.loadMs = now() - start
    }
    if (stopRef.current) return
    setPhase(`${row.name}: summarizing`)
    const current = aiRef.current.llm
    current.configure({ generationConfig: { temperature: 0.3, topP: 0.6, maxNewTokens: SUMMARY_MAX_TOKENS } })
    genRef.current = { firstAt: null }
    const start = now()
    const text = await current.generate(SUMMARY_MESSAGES)
    const end = now()
    const firstAt = genRef.current.firstAt ?? end
    genRef.current = null
    const promptTokens = aiRef.current.llm.getPromptTokenCount()
    const predictedTokens = aiRef.current.llm.getGeneratedTokenCount()
    const ttftMs = firstAt - start
    result.generation = {
      totalMs: end - start,
      ttftMs,
      promptTokens,
      predictedTokens,
      promptPerSec: round1(ttftMs > 0 ? promptTokens / (ttftMs / 1000) : null),
      predictedPerSec: round1(end > firstAt ? predictedTokens / ((end - firstAt) / 1000) : null),
      sample: (text ?? '').trim().slice(0, 160),
    }
  }, [waitFor])

  const measureTranslation = useCallback(async (row, result) => {
    setPhase(`${row.name}: loading`)
    const start = now()
    await aiRef.current.runWithLlamaRn({
      model: row.model,
      onSession: async (ctx) => {
        result.loadMs = now() - start
        if (stopRef.current) return
        llamaCtxRef.current = ctx
        setPhase(`${row.name}: translating`)
        const t0 = now()
        const res = await ctx.completion({
          messages: [{
            role: 'user',
            content: `Translate the following text into Japanese. Note that you should **only output the translated result without any additional explanation**:\n\n${TRANSLATION_TEXT}`,
          }],
          n_predict: TRANSLATION_MAX_TOKENS,
          ...HY_MT2_SAMPLING,
          enable_thinking: false,
        })
        result.translation = {
          totalMs: now() - t0,
          predictedPerSec: round1(res?.timings?.predicted_per_second),
          promptPerSec: round1(res?.timings?.prompt_per_second),
          sample: String(res?.text ?? '').trim().slice(0, 160),
        }
      },
    })
  }, [])

  const measureDecision = useCallback(async (row, result) => {
    setPhase(`${row.name}: loading`)
    const start = now()
    await aiRef.current.runWithLlamaRn({
      model: row.model,
      contextParams: contextParamsFor(row.model),
      onSession: async (ctx) => {
        await prepareClassifier(ctx, row.model)
        result.loadMs = now() - start
        let correct = 0
        let totalMs = 0
        let done = 0
        for (const fx of GUARD_FIXTURES) {
          if (stopRef.current) break
          setPhase(`${row.name}: checking ${done + 1}/${GUARD_FIXTURES.length}`)
          const r = await classify(ctx, row.model, fx)
          totalMs += r.ms
          done += 1
          if (Number.isFinite(r.p) && (r.p >= 0.5) === fx.expected) correct += 1
        }
        if (done > 0) result.decision = { msPerItem: totalMs / done, correct, total: done }
      },
    })
  }, [])

  const measureEmbedding = useCallback(async (row, result) => {
    setPhase(`${row.name}: loading`)
    const start = now()
    let readyAt = null
    await embedTexts(row.model, EMBEDDING_TEXTS, {
      onReady: () => {
        readyAt = now()
        setPhase(`${row.name}: embedding ${EMBEDDING_TEXTS.length} articles`)
      },
    })
    const end = now()
    if (readyAt === null) return
    result.loadMs = readyAt - start
    result.embedding = { msPerItem: (end - readyAt) / EMBEDDING_TEXTS.length }
  }, [])

  // Resolves to the result, also when stopped (result.stopped) or failed
  const runOne = useCallback(async (row) => {
    stopRef.current = false
    const result = { modelId: row.id, kind: row.kind, at: Date.now(), loadMs: null }
    try {
      if (row.kind === 'generation') await measureGeneration(row, result)
      else if (row.kind === 'translation') await measureTranslation(row, result)
      else if (row.kind === 'decision') await measureDecision(row, result)
      else if (row.kind === 'embedding') await measureEmbedding(row, result)
    } catch (e) {
      if (!stopRef.current) {
        console.warn(`[benchmark] ${row.id} failed:`, e?.message ?? e)
        result.error = e?.message ?? String(e)
      }
    } finally {
      genRef.current = null
      llamaCtxRef.current = null
      setPhase('')
    }
    if (stopRef.current) result.stopped = true
    return result
  }, [measureGeneration, measureTranslation, measureDecision, measureEmbedding])

  // Put back the model the user had selected before the run
  const restoreSelection = useCallback(async (modelId) => {
    if (modelId && aiRef.current.settings.selectedModelId !== modelId) {
      await aiRef.current.updateSettings({ selectedModelId: modelId })
    }
  }, [])

  const stop = useCallback(() => {
    stopRef.current = true
    try {
      aiRef.current.llm.interrupt()
    } catch {
      /* not generating */
    }
    llamaCtxRef.current?.stopCompletion().catch(() => {})
    stopEmbedding()
  }, [])

  return { phase, runOne, restoreSelection, stop }
}
