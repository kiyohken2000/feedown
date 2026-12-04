// Embeds texts with bge-m3 in its own llama.rn context.
//
// - CPU only (n_gpu_layers 0): the summary model (executorch) keeps the GPU
//   and stays loaded. bge-m3 Q4_K_M is 0.44 GB.
// - One batch at a time. The context is released after each batch, so the
//   model is not held in memory between refreshes.
// - stopEmbedding() ends a batch between texts and waits for the release.
//   runWithLlamaRn (translation) calls it before loading its own model, so the
//   two never sit in memory together on a 4 GB phone.

import { initLlama } from 'llama.rn'
import { modelPathFor, toNativePath } from '../llama/download'

// Titles + 300 characters of description stay far below this
const CONTEXT = 512

let running = null // Promise of the batch in progress
let stopRequested = false

export async function stopEmbedding() {
  stopRequested = true
  try {
    await running
  } catch {
    /* the batch reports its own error */
  }
}

// Returns an array aligned with texts (null where stopped before reaching it).
// onReady: called once the model is loaded (the benchmark times load and
// embedding separately).
export async function embedTexts(model, texts, { onReady } = {}) {
  // Queue behind a batch that is still running (a refresh can start one
  // before the previous finished)
  while (running) {
    try {
      await running
    } catch {
      /* ignore */
    }
  }
  stopRequested = false
  const run = (async () => {
    let ctx = null
    const out = new Array(texts.length).fill(null)
    try {
      ctx = await initLlama({
        model: toNativePath(modelPathFor(model)),
        n_ctx: CONTEXT,
        n_batch: CONTEXT,
        n_ubatch: CONTEXT,
        n_gpu_layers: 0,
        embedding: true,
        pooling_type: 'cls',
      })
      onReady?.()
      for (let i = 0; i < texts.length; i++) {
        if (stopRequested) break
        const { embedding } = await ctx.embedding(texts[i])
        out[i] = embedding
      }
      return out
    } finally {
      if (ctx) {
        try {
          await ctx.release()
        } catch (e) {
          console.warn('[similar] release failed:', e?.message ?? e)
        }
      }
    }
  })()
  running = run
  try {
    return await run
  } finally {
    running = null
  }
}
