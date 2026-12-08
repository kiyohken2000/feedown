import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
// TTS: needs porting to the new API first (the /legacy subpath is gone in 1.0)
/*
import {
  // useTextToSpeech,
  // KOKORO_SMALL,
  // KOKORO_VOICE_AF_HEART,
  // KOKORO_VOICE_AF_RIVER,
  // KOKORO_VOICE_AF_SARAH,
  // KOKORO_VOICE_AM_ADAM,
  // KOKORO_VOICE_AM_MICHAEL,
  // KOKORO_VOICE_BF_EMMA,
  // KOKORO_VOICE_BM_DANIEL,
} from 'react-native-executorch/legacy'
*/
import { initLlama } from 'llama.rn'
import { stopEmbedding } from '../ai/similar/embedder'
import {
  FEEDOWN_DEFAULT_LLM_ID,
  FEEDOWN_LLM_MODELS,
  engineOf,
  getModelById,
} from '../ai/models'
import {
  DEFAULT_AI_SETTINGS,
  getAiSettings,
  saveAiSettings,
} from '../ai/aiStorage'
import {
  LFM3_1_7B_MODEL,
  deleteModel as deleteLlamaModel,
  getModelStatus as getLlamaModelStatus,
  modelPathFor,
  toNativePath,
} from '../ai/llama'
import { useLlamaRnLLM } from '../ai/llama/useLlamaRnLLM'
import { sweepExpiredAiCache } from '../ai/aiCache'
import { canRunOnDevice } from '../ai/llama/models'
import { useExecutorchLLM } from '../ai/executorch/useExecutorchLLM'
import {
  deleteModelFiles,
  getDownloadedBytes,
  modelUrls,
  removeAllModelFiles,
} from '../ai/executorch/files'

// Bumped when the on-disk executorch model files change. 2 = the
// react-native-executorch 0.11 new-API exports; 3 = 1.0.0, whose registry
// points at v1.0.0 URLs (ExecuTorch 1.6), so files land at new paths. The old
// files are deleted and every model must be downloaded again, so
// downloadedModelIds is cleared and auto-load is turned off.
const EXECUTORCH_STORE_VERSION = 3

async function migrateExecutorchStore(loaded) {
  if (loaded.executorchStoreVersion === EXECUTORCH_STORE_VERSION) return loaded
  const removed = await removeAllModelFiles()
  console.log(`[ai] executorch store → v${EXECUTORCH_STORE_VERSION}: removed ${removed} old files`)
  // llama.rn models (LFM3) keep their GGUF files in another directory. Check
  // the file: below 8 GB the default id is now a llama.rn model too, and its
  // old executorch download must not count as the GGUF being there.
  const ids = loaded.downloadedModelIds ?? []
  const hasGguf = await Promise.all(ids.map(async (id) => {
    const model = getModelById(id)
    if (engineOf(model) !== 'llama_rn') return false
    try {
      return (await getLlamaModelStatus(model.llamaModel)).downloaded
    } catch {
      return false
    }
  }))
  const keptIds = ids.filter((_, i) => hasGguf[i])
  const next = {
    ...loaded,
    executorchStoreVersion: EXECUTORCH_STORE_VERSION,
    downloadedModelIds: keptIds,
    downloadEnabled: loaded.downloadEnabled === true && keptIds.includes(loaded.selectedModelId),
  }
  await saveAiSettings(next)
  return next
}

// A model taken out of FEEDOWN_LLM_MODELS (Qwen3.5 in 1.0.19) falls back to
// the default, so the settings screen and downloads don't point at it
async function dropRemovedModels(loaded) {
  const known = (loaded.downloadedModelIds ?? []).filter((id) => getModelById(id))
  const selectedKnown = !loaded.selectedModelId || getModelById(loaded.selectedModelId)
  if (selectedKnown && known.length === (loaded.downloadedModelIds ?? []).length) return loaded
  const next = {
    ...loaded,
    downloadedModelIds: known,
    ...(selectedKnown
      ? {}
      : { selectedModelId: FEEDOWN_DEFAULT_LLM_ID, downloadEnabled: known.includes(FEEDOWN_DEFAULT_LLM_ID) }),
  }
  await saveAiSettings(next)
  return next
}

// TTS: uncomment to re-enable
// const TTS_VOICE_MAP = {
//   af_heart:   KOKORO_VOICE_AF_HEART,
//   af_river:   KOKORO_VOICE_AF_RIVER,
//   af_sarah:   KOKORO_VOICE_AF_SARAH,
//   am_adam:    KOKORO_VOICE_AM_ADAM,
//   am_michael: KOKORO_VOICE_AM_MICHAEL,
//   bf_emma:    KOKORO_VOICE_BF_EMMA,
//   bm_daniel:  KOKORO_VOICE_BM_DANIEL,
// }

const AiContext = createContext(null)

export function AiProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULT_AI_SETTINGS)
  const [initialized, setInitialized] = useState(false)
  // While a llama.rn session is active we MUST suspend executorch so two
  // engines do not contend for the iOS Metal working set (jetsam OOM risk
  // on 4GB devices). Reflects the orchestrator state below.
  const [llamaActive, setLlamaActive] = useState(false)
  const llamaActiveRef = useRef(false)
  // { background, stopRequested, done } of the llama.rn session in progress
  const llamaSessionRef = useRef(null)
  // セッション中に「ダウンロード済み登録済み」かどうかを追跡 (重複 AsyncStorage 書き込み防止)
  const markedRef = useRef(new Set())

  useEffect(() => {
    getAiSettings()
      .then(migrateExecutorchStore)
      .then(dropRemovedModels)
      .then((loaded) => {
        setSettings(loaded)
        setInitialized(true)
      })
  }, [])

  // Drop AI results older than 7 days (#14) once startup has settled
  // (InteractionManager is gone from RN core; requestIdleCallback replaces it)
  useEffect(() => {
    const sweep = () => {
      sweepExpiredAiCache().then((n) => {
        if (n > 0) console.log(`[ai] removed ${n} expired cache records`)
      })
    }
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(sweep, { timeout: 10000 })
      return () => cancelIdleCallback(id)
    }
    const timer = setTimeout(sweep, 3000)
    return () => clearTimeout(timer)
  }, [])

  const selectedModel = useMemo(() => {
    // 保存された selectedModelId が現端末の RAM 要件を満たさない場合
    // (e.g., Gemma 4 を選択済みの状態で 4GB 端末で起動) はデフォルトに
    // フォールバック。useExecutorchLLM がロード試行して jetsam OOM するのを防ぐ。
    const m = getModelById(settings.selectedModelId)
    if (m && canRunOnDevice(m).ok) return m
    return getModelById(FEEDOWN_DEFAULT_LLM_ID)
  }, [settings.selectedModelId])

  // The general LLM runs on executorch or llama.rn depending on the selected
  // model (`engine` in ai/models.js). Both hooks are always called (hook
  // rules); only the selected engine loads, the other stays released, and
  // `llm` is whichever is active — callers never see the difference.
  // Same approach as kiyohken2000/priveat's LLMProvider.
  //
  // preventLoad: AI 無効 / 初期化未完了 / ユーザーが Download を押していない
  // / llama.rn セッション (翻訳・判定) が GPU を占有中
  const engine = engineOf(selectedModel)
  const blocked = !initialized || !settings.enabled || !settings.downloadEnabled || llamaActive
  const executorchLLM = useExecutorchLLM({
    // The hook needs a model even while idle; any executorch entry will do
    model:
      selectedModel?.executorchModel
      ?? FEEDOWN_LLM_MODELS.find((m) => m.executorchModel).executorchModel,
    preventLoad: blocked || engine !== 'executorch',
  })
  const llamaLLM = useLlamaRnLLM({
    model: selectedModel?.llamaModel ?? LFM3_1_7B_MODEL,
    preventLoad: blocked || engine !== 'llama_rn',
  })
  const llm = engine === 'llama_rn' ? llamaLLM : executorchLLM

  // TTS: uncomment to re-enable
  // const selectedVoice = TTS_VOICE_MAP[settings.ttsVoiceId] ?? KOKORO_VOICE_AF_HEART
  // const tts = useTextToSpeech({
  //   model: KOKORO_SMALL,
  //   voice: selectedVoice,
  //   preventLoad: !initialized || !settings.ttsEnabled || !settings.ttsDownloadEnabled,
  // })

  // LLM モデルが ready になったらダウンロード済みリストに記録
  useEffect(() => {
    if (!llm.isReady || !settings.downloadEnabled || !settings.selectedModelId) return
    const modelId = settings.selectedModelId
    if (markedRef.current.has(modelId)) return
    markedRef.current.add(modelId)
    setSettings((prev) => {
      const already = (prev.downloadedModelIds ?? []).includes(modelId)
      if (already) return prev
      const next = {
        ...prev,
        downloadedModelIds: [...(prev.downloadedModelIds ?? []), modelId],
      }
      saveAiSettings(next)
      return next
    })
  }, [llm.isReady]) // eslint-disable-line react-hooks/exhaustive-deps

  // TTS: uncomment to re-enable
  // useEffect(() => {
  //   if (!tts.isReady || !settings.ttsDownloadEnabled || !settings.ttsVoiceId) return
  //   const voiceId = settings.ttsVoiceId
  //   const ttsKey = `tts:${voiceId}`
  //   if (markedRef.current.has(ttsKey)) return
  //   markedRef.current.add(ttsKey)
  //   setSettings((prev) => {
  //     const already = (prev.ttsDownloadedVoiceIds ?? []).includes(voiceId)
  //     if (already) return prev
  //     const next = {
  //       ...prev,
  //       ttsDownloadedVoiceIds: [...(prev.ttsDownloadedVoiceIds ?? []), voiceId],
  //     }
  //     saveAiSettings(next)
  //     return next
  //   })
  // }, [tts.isReady]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateSettings = async (patch) => {
    let next = { ...settings, ...patch }
    if (patch.selectedModelId && patch.selectedModelId !== settings.selectedModelId) {
      const alreadyDownloaded = (settings.downloadedModelIds ?? []).includes(patch.selectedModelId)
      next = { ...next, downloadEnabled: alreadyDownloaded }
    }
    // TTS: uncomment to re-enable
    // if (patch.ttsVoiceId && patch.ttsVoiceId !== settings.ttsVoiceId) {
    //   const alreadyDownloaded = (settings.ttsDownloadedVoiceIds ?? []).includes(patch.ttsVoiceId)
    //   next = { ...next, ttsDownloadEnabled: alreadyDownloaded }
    // }
    setSettings(next)
    await saveAiSettings(next)
  }

  // URLs used by the other downloaded models. Models of one family share
  // tokenizer files, so deleting one model must keep those.
  const downloadedIdsRef = useRef([])
  downloadedIdsRef.current = settings.downloadedModelIds ?? []
  const sharedUrlsExcept = useCallback(
    (modelId) =>
      downloadedIdsRef.current
        .filter((id) => id !== modelId)
        .flatMap((id) => modelUrls(getModelById(id)?.executorchModel)),
    [],
  )

  // Returns total bytes on disk for the given model, or 0 if not downloaded
  const getModelSize = useCallback(async (modelId) => {
    const model = getModelById(modelId)
    if (model?.llamaModel) {
      const status = await getLlamaModelStatus(model.llamaModel)
      return status.downloaded ? status.bytes : 0
    }
    if (!model?.executorchModel) return 0
    return getDownloadedBytes(model.executorchModel)
  }, [])

  // Run a llama.rn (GGUF) session — translation (Hy-MT2), the d1 decision
  // model (topic highlights, chat guard) and the benchmark. Swaps the GPU
  // owner: executorch is suspended (preventLoad=true → useExecutorchLLM
  // cleanup releases its Metal allocations), then llama.cpp loads the GGUF,
  // the caller drives it inside `onSession`, then the ctx is released and
  // executorch is allowed to reload (eager on the next render).
  //
  // One session at a time. A `background` session (topic highlights) gives
  // way: a foreground request asks it to stop, waits for its release, then
  // runs. A background request while anything runs is rejected, as is a
  // foreground request while another foreground session runs.
  //
  // contextParams: passed to initLlama (n_ctx, n_gpu_layers, sampling, ...).
  // onSession(ctx, { shouldStop }): drives the ctx; background sessions must
  // check shouldStop() between steps. Its return value is returned.
  const runWithLlamaRn = useCallback(async ({ model, contextParams = {}, onSession, background = false }) => {
    const current = llamaSessionRef.current
    if (current) {
      if (background || !current.background) {
        throw new Error('llama.rn session already in progress')
      }
      current.stopRequested = true
      await current.done
    }
    if (llamaSessionRef.current) {
      // Another foreground request won the race while this one waited
      throw new Error('llama.rn session already in progress')
    }
    let finish
    const session = {
      background,
      stopRequested: false,
      done: new Promise((r) => { finish = r }),
    }
    llamaSessionRef.current = session
    llamaActiveRef.current = true
    setLlamaActive(true)

    // Give executorch a moment to flush its Metal allocations before
    // llama.cpp asks for the GPU working set. Without this the two
    // engines can briefly coexist and trip jetsam on 4GB devices.
    const swapDelayMs = 400

    let ctx = null
    try {
      // The favorites-similarity embedder runs on its own context; let it
      // finish its current text and release before this model loads
      await stopEmbedding()
      await new Promise((r) => setTimeout(r, swapDelayMs))
      if (session.stopRequested) return undefined
      ctx = await initLlama({
        model: toNativePath(modelPathFor(model)),
        n_ctx: 4096,
        n_gpu_layers: 99,
        ...contextParams,
      })
      return await onSession(ctx, { shouldStop: () => session.stopRequested })
    } finally {
      try {
        if (ctx) await ctx.release()
      } catch (e) {
        console.warn('[AiContext] llama ctx release failed:', e?.message ?? e)
      }
      llamaSessionRef.current = null
      llamaActiveRef.current = false
      setLlamaActive(false)
      finish()
    }
  }, [])

  // Ask a background session (topic highlights) to stop, e.g. when the user
  // opens an article and may ask for a summary. Resolves once it released.
  const stopBackgroundLlama = useCallback(async () => {
    const current = llamaSessionRef.current
    if (!current?.background) return
    current.stopRequested = true
    await current.done
  }, [])

  // 進行中の DL を中断する。useExecutorchLLM は単一インスタンスで
  // selectedModel しか追跡しないため、別モデルへの切替や AI 無効化で DL が
  // 中途半端に放棄されると partial file が残る。Cancel ではまず
  // downloadEnabled を落として hook のクリーンアップ (download の abort) を
  // 誘発し、その後 partial を含むファイルを消して次回 DL を clean に始める。
  const cancelDownload = useCallback(async (modelId) => {
    setSettings((prev) => {
      const next = { ...prev, downloadEnabled: false }
      saveAiSettings(next)
      return next
    })
    // preventLoad=true で download が abort される猶予を少し置いてから削除
    await new Promise((r) => setTimeout(r, 300))
    const model = getModelById(modelId)
    if (model?.llamaModel) {
      await deleteLlamaModel(model.llamaModel)
      return
    }
    if (!model?.executorchModel) return
    await deleteModelFiles(model.executorchModel, sharedUrlsExcept(modelId))
  }, [sharedUrlsExcept])

  // Delete the on-disk files for the given model and update settings
  const deleteModel = useCallback(async (modelId) => {
    const model = getModelById(modelId)
    if (model?.llamaModel) {
      await deleteLlamaModel(model.llamaModel)
    } else if (model?.executorchModel) {
      await deleteModelFiles(model.executorchModel, sharedUrlsExcept(modelId))
    } else {
      return
    }
    markedRef.current.delete(modelId)
    setSettings((prev) => {
      const next = {
        ...prev,
        downloadedModelIds: (prev.downloadedModelIds ?? []).filter((id) => id !== modelId),
      }
      // If the deleted model is the currently selected one, also disable auto-load
      if (prev.selectedModelId === modelId) {
        next.downloadEnabled = false
      }
      saveAiSettings(next)
      return next
    })
  }, [sharedUrlsExcept])

  return (
    <AiContext.Provider
      value={{
        llm,
        settings,
        updateSettings,
        selectedModel,
        initialized,
        getModelSize,
        deleteModel,
        cancelDownload,
        runWithLlamaRn,
        stopBackgroundLlama,
        llamaActive,
      }}
    >
      {children}
    </AiContext.Provider>
  )
}

export function useAi() {
  return useContext(AiContext)
}
