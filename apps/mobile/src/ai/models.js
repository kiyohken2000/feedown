import { Platform } from 'react-native'
import { models } from 'react-native-executorch'
import {
  RAM_TIER,
  canRunOnDevice,
  LFM2_5_1_2B_INSTRUCT_MODEL,
  LFM2_5_1_2B_JP_MODEL,
  LFM3_1_7B_MODEL,
} from './llama/models'

// executorchModel = { modelPath, tokenizerPath, tokenizerConfigPath } as
// remote URLs from the react-native-executorch 1.0 registry (v1.0.0 exports,
// ExecuTorch 1.6).
// XNNPACK 8da4w everywhere except Gemma, matching the 0.9 / legacy picks.
//
// Context lengths of the v0.11.0 exports (get_max_context_len):
//   LFM2.5 1.2B / 350M: 16384, Qwen3: 8192.
//
// Qwen3.5 (0.8B / 2B) was dropped in 1.0.19: it is not in the 1.0 registry
// and its hub repo has no v1.0.0 (ExecuTorch 1.6) exports.

// Memory: executorch 1.0 (ExecuTorch 1.6) keeps about 3-4x the .pte size
// resident once an LLM is loaded (XNNPACK's packed weights live on the heap).
// Measured footprint of the whole app on the iOS simulator, idle ~420 MB:
//   LFM2.5 350M 1.8 GB, Qwen3 0.6B 2.7 GB, LFM2.5 1.2B 3.0 GB.
// iPhone 13 mini (4 GB) kills an app at ~2.1 GB, so the default LFM2.5 1.2B
// crashed at launch there. Hence the RAM gates below, and below 8 GB the
// default runs the same model as GGUF on llama.rn instead.
const EXECUTORCH_DEFAULT_OK = canRunOnDevice({ minDeviceRamBytes: RAM_TIER.TIER_8GB }).ok

export const FEEDOWN_DEFAULT_LLM_ID = 'lfm2_5_1_2b_instruct_quantized'
export const MODEL_DEFINITION_VERSION = '1'

export const DEFAULT_MAX_INPUT_CHARS = 4000

// Per-feature sampling lives in useArticleAi.js (STRUCTURED_GENERATION_CONFIG
// for summary/signals, CHAT_GENERATION_CONFIG for chat) and is applied via
// llm.configure() before each generate. Putting generationConfig on the model
// constants here would be dead code — useArticleAi.configure() overrides it.

export const FEEDOWN_LLM_MODELS = [
  {
    // Same id on every device so the setting and the AI cache carry over;
    // only the engine differs (see EXECUTORCH_DEFAULT_OK above)
    id: 'lfm2_5_1_2b_instruct_quantized',
    ...(EXECUTORCH_DEFAULT_OK
      ? { executorchModel: models.llm.LFM2_5_1_2B.XNNPACK_8DA4W }
      : { engine: 'llama_rn', llamaModel: LFM2_5_1_2B_INSTRUCT_MODEL }),
    displayName: 'LFM 2.5 - 1.2B Instruct',
    recommendation: 'recommended',
    features: ['summary'],
    notes: 'Balanced quality and performance.',
    maxInputChars: 5000,
  },
  // llama.rn (GGUF). `engine: 'llama_rn'` makes AiContext run it with
  // useLlamaRnLLM instead of executorch; everything else uses it the same way.
  {
    id: 'lfm3_1_7b',
    engine: 'llama_rn',
    llamaModel: LFM3_1_7B_MODEL,
    displayName: 'LFM 3 - 1.7B',
    recommendation: 'candidate',
    features: ['summary'],
    notes: 'Newer LFM generation (llama.rn). Follows instructions on long input better.',
    maxInputChars: 5000,
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
  },
  {
    id: 'lfm2_5_1_2b_jp',
    engine: 'llama_rn',
    llamaModel: LFM2_5_1_2B_JP_MODEL,
    displayName: 'LFM 2.5 - 1.2B JP',
    recommendation: 'candidate',
    features: ['summary'],
    notes: 'Tuned for Japanese (llama.rn).',
    maxInputChars: 5000,
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
  },
  {
    id: 'qwen3_0_6b_quantized',
    executorchModel: models.llm.QWEN3_0_6B.XNNPACK_8DA4W,
    displayName: 'Qwen 3 - 0.6B',
    recommendation: 'candidate',
    features: ['summary'],
    notes: 'Lightweight. Good starting point for testing.',
    maxInputChars: 4000,
    minDeviceRamBytes: RAM_TIER.TIER_8GB,
  },
  {
    id: 'qwen3_1_7b_quantized',
    executorchModel: models.llm.QWEN3_1_7B.XNNPACK_8DA4W,
    displayName: 'Qwen 3 - 1.7B',
    recommendation: 'candidate',
    features: ['summary'],
    notes: 'Higher quality, higher memory usage.',
    maxInputChars: 5000,
    minDeviceRamBytes: RAM_TIER.TIER_8GB,
  },
  {
    id: 'lfm2_5_350m_quantized',
    executorchModel: models.llm.LFM2_5_350M.XNNPACK_8DA4W,
    displayName: 'LFM 2.5 - 350M',
    recommendation: 'fallback',
    features: ['summary'],
    notes: 'For low-memory devices.',
    maxInputChars: 3000,
    minDeviceRamBytes: RAM_TIER.TIER_6GB,
  },
  {
    // executorch 0.9.1 で追加。iOS は MLX int4 (~2.89 GB), Android は
    // Vulkan 8da4w (~2.57 GB) を自動選択。
    //
    // RAM gate: iPhone 13 mini (3.6 GB reported, 4 GB physical) で jetsam
    // OOM が実機確認済み、iPhone Air (11.5 GB, A19 Pro) で動作確認済み。
    // 6 GB / 8 GB 端末は未検証のため保守的に TIER_8GB を要求 (iPhone 15
    // Pro / 16 / 16 Plus / iPad Air M1+ など)。Warm decode は ~30 tok/s で
    // LFM 2.5 1.2B の半分程度、初回 cold load は Metal shader コンパイル
    // で ~54s かかる点に注意。
    id: 'gemma4_e2b',
    executorchModel:
      Platform.OS === 'ios'
        ? models.llm.GEMMA4_E2B.MLX_INT4
        : models.llm.GEMMA4_E2B.VULKAN_8DA4W,
    displayName: 'Gemma 4 - E2B (experimental)',
    recommendation: 'candidate',
    features: ['summary'],
    notes:
      '~2.9 GB. First load takes ~1 min (Metal shader compile, cached after).',
    maxInputChars: 5000,
    minDeviceRamBytes: RAM_TIER.TIER_8GB,
  },
]

export function engineOf(model) {
  return model?.engine ?? 'executorch'
}

export function getModelById(id) {
  return FEEDOWN_LLM_MODELS.find((m) => m.id === id) ?? null
}
