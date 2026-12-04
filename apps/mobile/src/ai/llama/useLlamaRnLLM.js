// A llama.rn (GGUF) model behind the same shape as useExecutorchLLM
// (isReady / isGenerating / response / error / downloadProgress / configure /
// generate / interrupt / token counts), so the summary, signals, chat and
// translation code can use either engine without knowing which one it is.
// Ported from kiyohken2000/priveat (apps/mobile/src/state/useLlamaRnLLM.js).
//
// - Loads when preventLoad is false, downloading the GGUF first if needed
//   (like the executorch hook, which also downloads on load).
// - preventLoad = true releases the context. AiContext sets it while the
//   other engine is selected and while a runWithLlamaRn session (translation,
//   d1 decisions) needs the memory.
// - Every generate() is one-shot: callers pass the whole message list, as
//   with the executorch hook.

import { useCallback, useEffect, useRef, useState } from 'react'
import { initLlama } from 'llama.rn'
import { downloadModel, getModelStatus, modelPathFor, toNativePath } from './download'

const DEFAULT_N_CTX = 8192
// Same cap as the executorch hook: a model stuck in a loop can't run forever
const DEFAULT_MAX_NEW_TOKENS = 2048
// Let the other engine release its Metal allocations before this one loads
const SETTLE_MS = 400
const STOP_WORDS = ['</s>', '<|endoftext|>', '<|im_end|>', '<end_of_turn>', '<|eos|>']

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// executorch generationConfig names → llama.rn completion params. Fields the
// caller leaves out fall back to the model's recommended sampling.
export function toCompletionParams(generationConfig = {}, modelSampling = {}) {
  const g = generationConfig
  const params = { ...modelSampling }
  if (g.temperature !== undefined) params.temperature = g.temperature
  if (g.topP !== undefined) params.top_p = g.topP
  if (g.minP !== undefined) params.min_p = g.minP
  if (g.topK !== undefined) params.top_k = g.topK
  if (g.repetitionPenalty !== undefined) params.penalty_repeat = g.repetitionPenalty
  params.enable_thinking = !!g.enableThinking
  params.n_predict = g.maxNewTokens ?? DEFAULT_MAX_NEW_TOKENS
  return params
}

export function useLlamaRnLLM({ model, preventLoad = false }) {
  const [isReady, setIsReady] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [response, setResponse] = useState('')
  const [error, setError] = useState(null)
  const [downloadProgress, setDownloadProgress] = useState(0)

  const ctxRef = useRef(null)
  const generationRef = useRef(null)
  const genConfigRef = useRef({})
  const lastTimingsRef = useRef(null)

  useEffect(() => {
    setError(null)
    setDownloadProgress(0)
    if (preventLoad || !model) return undefined

    let unloaded = false
    let ctx = null
    let resumable = null

    ;(async () => {
      try {
        await sleep(SETTLE_MS)
        if (unloaded) return
        const status = await getModelStatus(model)
        if (!status.downloaded) {
          await downloadModel(
            model,
            ({ percent }) => {
              if (!unloaded) setDownloadProgress(percent)
            },
            { onStart: (r) => { resumable = r } },
          )
        }
        if (unloaded) return
        setDownloadProgress(1)
        ctx = await initLlama({
          model: toNativePath(modelPathFor(model)),
          n_ctx: model.nCtx ?? DEFAULT_N_CTX,
          n_gpu_layers: 99,
        })
        if (unloaded) {
          ctx.release().catch(() => {})
          return
        }
        ctxRef.current = ctx
        setIsReady(true)
      } catch (e) {
        if (unloaded) return
        console.warn('[llama.rn] load failed:', e?.message ?? e)
        setError(e)
      }
    })()

    return () => {
      unloaded = true
      // Switching away or cancelling stops a download in progress
      resumable?.pauseAsync().catch(() => {})
      ctxRef.current = null
      setIsReady(false)
      if (!ctx) return
      const release = () => ctx.release().catch((e) => {
        console.warn('[llama.rn] release failed:', e?.message ?? e)
      })
      // Releasing mid-completion would free the model under it: stop first
      const inFlight = generationRef.current
      if (inFlight) {
        ctx.stopCompletion().catch(() => {})
        inFlight.finally(release)
      } else {
        release()
      }
    }
  }, [model?.id, preventLoad]) // eslint-disable-line react-hooks/exhaustive-deps

  // Replaces the sampling config for the following generate calls, like the
  // executorch hook (temperature, topP, minP, repetitionPenalty, enableThinking)
  const configure = useCallback(({ generationConfig } = {}) => {
    genConfigRef.current = { ...(generationConfig ?? {}) }
  }, [])

  const generate = useCallback(
    async (messages) => {
      const ctx = ctxRef.current
      if (!ctx) throw new Error('Model is not loaded')
      if (generationRef.current) throw new Error('Model is already generating')

      setResponse('')
      setIsGenerating(true)
      lastTimingsRef.current = null
      const run = (async () => {
        const res = await ctx.completion(
          {
            messages,
            ...toCompletionParams(genConfigRef.current, model?.sampling),
            stop: STOP_WORDS,
          },
          (data) => {
            if (data?.token) setResponse((prev) => prev + data.token)
          },
        )
        lastTimingsRef.current = res?.timings ?? null
        return (res?.text ?? res?.content ?? '').toString()
      })()
      generationRef.current = run
      try {
        const text = await run
        // The final text, so callers watching isGenerating → false see all of it
        setResponse(text)
        return text
      } finally {
        generationRef.current = null
        setIsGenerating(false)
      }
    },
    [model?.sampling],
  )

  const interrupt = useCallback(() => {
    ctxRef.current?.stopCompletion().catch(() => {})
  }, [])

  const getGeneratedTokenCount = useCallback(() => lastTimingsRef.current?.predicted_n ?? 0, [])
  const getPromptTokenCount = useCallback(() => lastTimingsRef.current?.prompt_n ?? 0, [])

  return {
    isReady,
    isGenerating,
    response,
    error,
    downloadProgress,
    configure,
    generate,
    interrupt,
    getGeneratedTokenCount,
    getPromptTokenCount,
  }
}
