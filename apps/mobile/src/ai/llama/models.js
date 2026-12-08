// llama.rn-backed model catalog and device RAM gating.
//
// Production scope is intentionally narrow: only the translation specialist
// (Hy-MT2 1.8B Q4_K_M). Phase F (Gemma 3 1B-IT vs LFM2.5 1.2B summary bench
// on A15) showed executorch is 55% faster on the general-purpose path, so
// general LLM stays on executorch. See docs/llama-rn-post-merge-plan.md.
//
// Broader model lists (Hy-MT2 Q6_K, Gemma 3 1B, Gemma 4 E2B, Qwen3 0.6B) live
// on poc/llama-rn-gemma4 in apps/mobile/src/ai/llamaRnPoC.js for future
// benchmarking only.

import * as Device from 'expo-device'

// iOS Device.totalMemory returns usable RAM (~90% of physical). iPhone 13
// mini (4GB physical) reports 3.6GB. So tier thresholds sit just below the
// expected reported value of each class. Calibrated against iPhone 13 mini
// (A15, 4GB): Metal working set = 2863MB, app baseline + KV/compute ≈ 1GB,
// so safe weight cap is ~1.8GB on 4GB devices. 6/8GB tiers extrapolated.
export const RAM_TIER = {
  TIER_4GB: 3.5 * 1024 ** 3,
  TIER_6GB: 5.3 * 1024 ** 3,
  TIER_8GB: 7.0 * 1024 ** 3,
}

// Maps the (slightly-below-class) threshold back to the physical-class label,
// so the user-facing message says "Needs ~4GB+" not "Needs ~3GB+".
const RAM_TIER_LABEL = new Map([
  [RAM_TIER.TIER_4GB, '4'],
  [RAM_TIER.TIER_6GB, '6'],
  [RAM_TIER.TIER_8GB, '8'],
])

export function getDeviceRamBytes() {
  return Device.totalMemory ?? null
}

export function canRunOnDevice(model, ramBytes = getDeviceRamBytes()) {
  if (model?.minDeviceRamBytes == null) return { ok: true }
  if (ramBytes == null) {
    return { ok: false, reason: 'Device RAM unknown — cannot verify capacity' }
  }
  if (ramBytes < model.minDeviceRamBytes) {
    const need =
      RAM_TIER_LABEL.get(model.minDeviceRamBytes) ??
      Math.round(model.minDeviceRamBytes / 1024 ** 3).toString()
    const have = (ramBytes / 1024 ** 3).toFixed(1)
    return { ok: false, reason: `Needs ~${need}GB+ RAM (this device: ${have}GB)` }
  }
  return { ok: true }
}

// Hy-MT2 recommended sampling for non-Chinese targets (temp 0.7 / top_p 0.6
// / top_k 20 / rep_penalty 1.05) per the model card.
export const HY_MT2_SAMPLING = {
  temperature: 0.7,
  top_p: 0.6,
  top_k: 20,
  penalty_repeat: 1.05,
}

export const HY_MT2_TRANSLATION_MODEL = {
  id: 'Hy-MT2-1.8B-Q4_K_M',
  displayName: 'Hy-MT2 1.8B Q4_K_M',
  url: 'https://huggingface.co/tencent/Hy-MT2-1.8B-GGUF/resolve/main/Hy-MT2-1.8B-Q4_K_M.gguf',
  expectedBytes: 1_133_000_000, // ~1.13 GB
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  sampling: HY_MT2_SAMPLING,
}

// SemIf 方式 (1 トークン生成 + ラベル確率読み) の意味分類ベンチ用候補。
// _temp/HANDOFF_llama_rn_semif.md §4 のデスクトップ実測で Qwen3.5-4B は確率が
// 使える分布、Gemma 4 E2B は 0/1 飽和、LFM2.5-1.2B は yes バイアスで不適。
// 4B (Q4_K_M ~2.5GB) と Gemma 4 E2B (最小 2.4GB) は iPhone 13 mini で OOM
// 確定 (docs/llama-rn-post-merge-plan.md) なので、4GB 端末で載る Qwen3.5
// 2B / 0.8B を測る。Benchmark 画面からのみ DL/実行する (本番 UI には出さない)。
export const JUDGE_SAMPLING = {
  // サンプラ適用後の確率が返るので temperature は 1 固定 (handoff §2)
  temperature: 1,
  n_probs: 20,
}

export const SEMIF_JUDGE_MODELS = [
  {
    id: 'Qwen3.5-2B-Q4_K_M',
    displayName: 'Qwen3.5 2B Q4_K_M',
    url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf',
    expectedBytes: 1_280_835_840, // ~1.28 GB
    minDeviceRamBytes: RAM_TIER.TIER_4GB, // Hy-MT2 Q4 (1.13GB) と同クラス
    sampling: JUDGE_SAMPLING,
    runtime: 'semif',
  },
  {
    id: 'Qwen3.5-0.8B-Q4_K_M',
    displayName: 'Qwen3.5 0.8B Q4_K_M',
    url: 'https://huggingface.co/unsloth/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf',
    expectedBytes: 532_517_120, // ~533 MB
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
    sampling: JUDGE_SAMPLING,
    runtime: 'semif',
  },
  // 対照用の plain transformer。Qwen3.5 2B が 13 mini で全件同一 logits を
  // 返した (0.12.4 の hybrid 対応疑い) ので、p が本文ごとに変わるかの確認。
  {
    id: 'Qwen3-0.6B-Q4_K_M',
    displayName: 'Qwen3 0.6B Q4_K_M (control)',
    url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    expectedBytes: 460_000_000, // ~460 MB
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
    sampling: JUDGE_SAMPLING,
    runtime: 'semif',
  },
  {
    id: 'gemma-3-1B-it-Q4_K_M',
    displayName: 'Gemma 3 1B-IT Q4_K_M (control)',
    url: 'https://huggingface.co/unsloth/gemma-3-1b-it-GGUF/resolve/main/gemma-3-1b-it-Q4_K_M.gguf',
    expectedBytes: 806_000_000, // ~806 MB
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
    sampling: JUDGE_SAMPLING,
    runtime: 'semif',
  },
]

// ---- Bench-only candidates (docs/llama-rn-post-merge-plan.md phase G) ------
// Downloaded from the Benchmark screen only; no feature uses them yet.
//   runtime: how the benchmark drives the model
//     'completion' — chat completion (summary / digest prompts)
//     'semif'      — one-token A/B judge (./judge.js)
//     'decide'     — ctx.decide() of a decision model (LFM d1)
//     'rerank'     — NLI zero-shot via ctx.parallel.rerank() (bge-m3-zeroshot)
//     'embedding'  — sentence embedding (bge-m3)

// Model card: temperature 0.1, top_k 50, repeat penalty 1.1 for general use.
// Needs llama.cpp b11960+ (llama.rn 0.13.0-rc.12+) for the lfm3 architecture.
export const LFM3_SAMPLING = {
  temperature: 0.1,
  top_k: 50,
  penalty_repeat: 1.1,
}

export const LFM3_1_7B_MODEL = {
  id: 'LFM3-1.7B-Q4_K_M',
  displayName: 'LFM3 1.7B Q4_K_M',
  url: 'https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-Q4_K_M.gguf',
  expectedBytes: 1_099_627_808,
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  sampling: LFM3_SAMPLING,
  runtime: 'completion',
}

// LFM2.5 sampling (model card): temperature 0.1, top_k 50, repeat penalty 1.05
export const LFM2_5_SAMPLING = {
  temperature: 0.1,
  top_k: 50,
  penalty_repeat: 1.05,
}

// The default LFM2.5 1.2B Instruct as GGUF, for devices below 8 GB:
// the executorch 1.0 build of the same model keeps ~3 GB resident, over the
// ~2.1 GB per-app limit of a 4 GB iPhone (see ai/models.js).
export const LFM2_5_1_2B_INSTRUCT_MODEL = {
  id: 'LFM2.5-1.2B-Instruct-Q4_K_M',
  displayName: 'LFM2.5 1.2B Instruct Q4_K_M',
  url: 'https://huggingface.co/LiquidAI/LFM2.5-1.2B-Instruct-GGUF/resolve/main/LFM2.5-1.2B-Instruct-Q4_K_M.gguf',
  expectedBytes: 730_895_168,
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  sampling: LFM2_5_SAMPLING,
  runtime: 'completion',
}

// LFM2.5 1.2B tuned for Japanese (LiquidAI). Same size class as the default
// executorch LFM2.5 1.2B; no executorch export exists, so it runs on
// llama.rn.
export const LFM2_5_1_2B_JP_MODEL = {
  id: 'LFM2.5-1.2B-JP-Q4_K_M',
  displayName: 'LFM2.5 1.2B JP Q4_K_M',
  url: 'https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-GGUF/resolve/main/LFM2.5-1.2B-JP-Q4_K_M.gguf',
  expectedBytes: 730_895_296,
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  sampling: LFM2_5_SAMPLING,
  runtime: 'completion',
}

// Gemma 4 E2B as a stronger generation candidate for 8 GB+ phones. 3.1 GB
// (per-layer embeddings make the file large for a "2B"); it ran out of
// memory on iPhone 13 mini (4 GB) in the earlier PoC. Sampling: Google's
// recommended values. Lab only for now.
export const GEMMA4_E2B_MODEL = {
  id: 'gemma-4-E2B-it-Q4_K_M',
  displayName: 'Gemma 4 E2B Q4_K_M',
  url: 'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_K_M.gguf',
  expectedBytes: 3_106_738_272,
  minDeviceRamBytes: RAM_TIER.TIER_8GB,
  sampling: { temperature: 1.0, top_p: 0.95, top_k: 64 },
  runtime: 'completion',
}

// Decision models answer typed questions in one forward pass. A question is
// read in one batch, so n_batch / n_ubatch must hold the whole state.
export const D1_DECISION_MODELS = [
  {
    // No Q4 build is published; Q8_0 is the smallest
    id: 'd1-omni-600M-Q8_0',
    displayName: 'LFM d1-omni 600M Q8_0',
    url: 'https://huggingface.co/LiquidAI/d1-omni-600M-GGUF/resolve/main/d1-omni-600M-Q8_0.gguf',
    expectedBytes: 407_207_584,
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
    runtime: 'decide',
  },
  {
    id: 'd1-2B-Q4_K_M',
    displayName: 'LFM d1 2B Q4_K_M',
    url: 'https://huggingface.co/LiquidAI/d1-2B-GGUF/resolve/main/d1-2B-Q4_K_M.gguf',
    expectedBytes: 1_099_629_888,
    minDeviceRamBytes: RAM_TIER.TIER_4GB,
    runtime: 'decide',
  },
]

// NLI cross-encoder, as used by Ember (kiyohken2000/5ch-browser-template)
export const BGE_M3_ZEROSHOT_MODEL = {
  id: 'bge-m3-zeroshot-v2.0-Q4_K_M',
  displayName: 'bge-m3-zeroshot v2.0 Q4_K_M',
  url: 'https://huggingface.co/votepurchase/bge-m3-zeroshot-v2.0-GGUF/resolve/main/bge-m3-zeroshot-v2.0-Q4_K_M.gguf',
  expectedBytes: 438_373_760,
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  runtime: 'rerank',
}

// Embedding-only bge-m3 (1024 dims, CLS pooling). Not the zeroshot model.
export const BGE_M3_EMBEDDING_MODEL = {
  id: 'bge-m3-Q4_K_M',
  displayName: 'bge-m3 (embedding) Q4_K_M',
  url: 'https://huggingface.co/gpustack/bge-m3-GGUF/resolve/main/bge-m3-Q4_K_M.gguf',
  expectedBytes: 437_778_496,
  minDeviceRamBytes: RAM_TIER.TIER_4GB,
  runtime: 'embedding',
}

// Everything the Benchmark screen downloads by itself (Hy-MT2 comes from
// AI Settings instead)
export const BENCH_ONLY_LLAMA_MODELS = [
  LFM3_1_7B_MODEL,
  GEMMA4_E2B_MODEL,
  ...D1_DECISION_MODELS,
  BGE_M3_ZEROSHOT_MODEL,
  ...SEMIF_JUDGE_MODELS,
  BGE_M3_EMBEDDING_MODEL,
]

// The decision model the app uses (#25 topic highlights, #30 chat guard).
// Chosen over d1-omni 600M, bge-m3-zeroshot and Qwen3.5 2B on the
// 2026-12-04 bench (docs/llama-rn-post-merge-plan.md phase G).
export const D1_2B_MODEL = D1_DECISION_MODELS[1]
