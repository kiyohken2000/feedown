// Stateless LLM hook on top of the react-native-executorch new API (1.0).
//
// Returns the same shape the app used from the legacy `useLLM` hook
// (isReady / isGenerating / response / error / downloadProgress /
// configure / generate / interrupt / token counts), so useArticleAi,
// useArticleTranslation and the benchmark keep working unchanged.
//
// Why not useLLMChatSession: the chat session owns the conversation history
// and appends every turn to it, while every caller here sends the full
// `messages` array per call (summary / signals / translation are one-shot,
// chat re-sends its own history). So this builds the same pipeline the chat
// session uses — download → tokenizer_config → chat preprocessor → runner —
// and resets the KV cache before each generate.
//
// Why bother: the 0.11 exports have far larger contexts than the 0.9 ones
// the legacy API is pinned to (LFM2.5 1.2B: 2048 → 16384 tokens), so long
// Japanese articles no longer need to be cut in half.

import { useCallback, useEffect, useRef, useState } from 'react'
import RNBlobUtil from 'react-native-blob-util'
import { scheduleOnRN } from 'react-native-worklets'
import { download, llm as rneLlm, wrapAsync } from 'react-native-executorch'

const { createLLMRunner, createChatPreprocessor, parseTokenizerConfig, compileJsonSchemaConstraints } = rneLlm

// Upper bound per call so a model stuck in a repetition loop can't run all
// the way to the end of a 16k context. Large enough for the LFM translation
// fallback (≈2500 chars in, similar length out).
const DEFAULT_MAX_NEW_TOKENS = 2048

// Prefill chunk size. The runner only checks stop() between forward calls,
// and its default chunk is the model's whole max_seq_len (2048 for LFM2.5):
// one forward over an article-sized chat prompt took 13 s on iPhone 13 mini,
// during which Stop did nothing. Exports whose forward takes fewer tokens
// (LFM2.5 MLX: 65; Qwen3.5 took 1) reject a larger prefillLen; for those
// the engine falls back to the model default (see generate).
const PREFILL_CHUNK_TOKENS = 256

function generateWorklet(runner, prompt, genConfig, stopTokens, onToken) {
  'worklet'

  let text = ''
  const stats = runner.generate(prompt, genConfig, (token) => {
    if (stopTokens.includes(token)) return
    text += token
    scheduleOnRN(onToken, token)
  })
  return { text, stats }
}

const generateAsync = wrapAsync(generateWorklet)

function stripStopTokens(text, stopTokens) {
  return stopTokens.reduce((acc, t) => acc.split(t).join(''), text)
}

function isAbortError(e) {
  return e?.code === 'DOWNLOAD_ABORTED' || e?.name === 'AbortError'
}

export function useExecutorchLLM({ model, preventLoad = false }) {
  const [isReady, setIsReady] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [response, setResponse] = useState('')
  const [error, setError] = useState(null)
  const [downloadProgress, setDownloadProgress] = useState(0)

  // { runner, preprocessor, stopTokens } once loaded
  const engineRef = useRef(null)
  // in-flight generate promise, so unload can wait for it before disposing
  const generationRef = useRef(null)
  const genConfigRef = useRef({})
  const lastStatsRef = useRef(null)

  useEffect(() => {
    setError(null)
    setDownloadProgress(0)
    if (preventLoad || !model) return undefined

    const controller = new AbortController()
    let unloaded = false
    let engine = null

    ;(async () => {
      try {
        const local = await download(model, {
          onProgress: setDownloadProgress,
          signal: controller.signal,
        })
        if (unloaded) return
        const configJson = await RNBlobUtil.fs.readFile(local.tokenizerConfigPath, 'utf8')
        const { chatTemplate, bosToken, eosToken, stopTokens } = parseTokenizerConfig(
          JSON.parse(configJson),
        )
        const preprocessor = createChatPreprocessor({ chatTemplate, bosToken, eosToken })
        const runner = await createLLMRunner(local.modelPath, local.tokenizerPath)
        if (unloaded) {
          runner.dispose()
          preprocessor.dispose()
          return
        }
        engine = {
          runner,
          preprocessor,
          stopTokens,
          prefillLen: PREFILL_CHUNK_TOKENS,
          tokenizerPath: local.tokenizerPath,
          tokenizerConfigPath: local.tokenizerConfigPath,
          // schema JSON → Promise of the compiled constraints, or null when
          // this tokenizer can't be constrained
          schemas: new Map(),
        }
        engineRef.current = engine
        setIsReady(true)
      } catch (e) {
        if (unloaded || isAbortError(e)) return
        console.warn('[executorch] load failed:', e?.message ?? e)
        setError(e)
      }
    })()

    return () => {
      unloaded = true
      controller.abort()
      engineRef.current = null
      setIsReady(false)
      if (!engine) return
      const dispose = () => {
        engine.runner.dispose()
        engine.preprocessor.dispose()
      }
      // Disposing mid-generate would free the model under the worklet; stop
      // it and release once the in-flight call returns.
      const inFlight = generationRef.current
      if (inFlight) {
        engine.runner.stop()
        inFlight.finally(dispose)
      } else {
        dispose()
      }
    }
  }, [model?.modelPath, model?.tokenizerPath, model?.tokenizerConfigPath, preventLoad]) // eslint-disable-line react-hooks/exhaustive-deps

  // Replaces (not merges) the sampling config for the following generate
  // calls. Same field names as the legacy generationConfig (temperature,
  // topP, minP, repetitionPenalty). `jsonSchema` constrains sampling so the
  // output can only be JSON matching it (executorch 1.0; llama.rn ignores it).
  const jsonSchemaRef = useRef(null)
  const configure = useCallback(({ generationConfig, jsonSchema } = {}) => {
    genConfigRef.current = { ...(generationConfig ?? {}) }
    jsonSchemaRef.current = jsonSchema ?? null
  }, [])

  // Compiled once per engine and schema (it reads the whole tokenizer)
  const constraintsFor = useCallback(async (engine, schema) => {
    const key = JSON.stringify(schema)
    if (!engine.schemas.has(key)) {
      engine.schemas.set(
        key,
        compileJsonSchemaConstraints(schema, {
          tokenizerPath: engine.tokenizerPath,
          tokenizerConfigPath: engine.tokenizerConfigPath,
        }).catch((e) => {
          console.warn('[executorch] JSON schema not usable, generating unconstrained:', e?.message ?? e)
          return null
        }),
      )
    }
    return engine.schemas.get(key)
  }, [])

  const onToken = useCallback((token) => {
    setResponse((prev) => prev + token)
  }, [])

  const generate = useCallback(
    async (messages) => {
      const engine = engineRef.current
      if (!engine) throw new Error('Model is not loaded')
      if (generationRef.current) throw new Error('Model is already generating')

      setResponse('')
      setIsGenerating(true)
      lastStatsRef.current = null
      const { enableThinking: thinkingSetting, ...sampling } = genConfigRef.current
      const schema = jsonSchemaRef.current
      const run = (async () => {
        const compiled = schema && !engine.constraintsBroken ? await constraintsFor(engine, schema) : null
        // Thinking is off unless asked for, as in useLlamaRnLLM: templates
        // such as LFM3's and Qwen3's default it to on, which spends the token
        // budget on reasoning (and a JSON-constrained reply can't think anyway)
        const enableThinking = thinkingSetting ?? false
        engine.runner.reset()
        const prompt = engine.preprocessor.process(messages, messages.length, {
          addGenPrompt: true,
          enableThinking,
        })
        engine.preprocessor.clear()
        const config = { maxNewTokens: DEFAULT_MAX_NEW_TOKENS, ...sampling }
        const runOnce = () => {
          const genConfig = engine.prefillLen ? { ...config, prefillLen: engine.prefillLen } : { ...config }
          // A fresh callback per generation: it tracks the bytes emitted so far
          if (compiled && !engine.constraintsBroken) genConfig.constraints = compiled.forGeneration()
          return generateAsync(engine.runner, prompt, genConfig, engine.stopTokens, onToken)
        }
        let result
        try {
          result = await runOnce()
        } catch (e) {
          if (engine.prefillLen && /prefillLen/.test(e?.message ?? '')) {
            // This export's forward takes fewer tokens per call; use its default.
            engine.prefillLen = undefined
          } else if (compiled && !engine.constraintsBroken) {
            // The sampler found no valid token, or the callback could not run
            // on the worklet: drop the constraint for this model and retry
            // (jsonOutput.js still repairs unconstrained output)
            console.warn('[executorch] JSON schema constraint failed, retrying unconstrained:', e?.message ?? e)
            engine.constraintsBroken = true
          } else {
            throw e
          }
          setResponse('')
          engine.runner.reset()
          result = await runOnce()
        }
        if (compiled) {
          console.log(`[executorch] JSON schema constraint ${engine.constraintsBroken ? 'off (failed)' : 'on'}`)
        }
        const { text, stats } = result
        lastStatsRef.current = stats
        return stripStopTokens(text, engine.stopTokens)
      })()
      generationRef.current = run
      try {
        const text = await run
        // Streamed tokens arrive via scheduleOnRN; set the final text so the
        // isGenerating → false effect in callers always sees the full output.
        setResponse(text)
        return text
      } finally {
        generationRef.current = null
        setIsGenerating(false)
      }
    },
    [onToken, constraintsFor],
  )

  const interrupt = useCallback(() => {
    engineRef.current?.runner.stop()
  }, [])

  const getGeneratedTokenCount = useCallback(() => lastStatsRef.current?.numTokens ?? 0, [])
  const getPromptTokenCount = useCallback(
    () => lastStatsRef.current?.prefill?.numTokens ?? 0,
    [],
  )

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
