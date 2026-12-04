// One interface over the four ways the benchmark asks "does this text match?"
// (docs/llama-rn-post-merge-plan.md phase G, steps 6 and 9). Each returns the probability that
// the item matches, so the models can be compared on the same fixtures.
//
//   semif  — one-token A/B completion, P(A) from the label probabilities
//   decide — ctx.decide() with a `noul` question (LFM d1 decision models)
//   rerank — NLI cross-encoder through ctx.parallel.rerank() (bge-m3-zeroshot)

import { judge } from './judge'

// Decision models read a question in one batch: n_batch / n_ubatch must hold
// the state (the longest fixture article is ~300 tokens).
const DECIDE_BATCH = 4096
// The cross-encoder reads premise + hypothesis in one batch, as in Ember
const RERANK_BATCH = 2048
const EMBEDDING_BATCH = 2048

export function contextParamsFor(model) {
  switch (model.runtime) {
    case 'decide':
      return { n_ctx: DECIDE_BATCH, n_batch: DECIDE_BATCH, n_ubatch: DECIDE_BATCH }
    case 'rerank':
      return {
        n_ctx: RERANK_BATCH,
        n_batch: RERANK_BATCH,
        n_ubatch: RERANK_BATCH,
        embedding: true,
        pooling_type: 'rank',
      }
    case 'embedding':
      return {
        n_ctx: EMBEDDING_BATCH,
        n_batch: EMBEDDING_BATCH,
        n_ubatch: EMBEDDING_BATCH,
        embedding: true,
        pooling_type: 'cls',
      }
    default:
      // semif prompts are ~300 tokens; the guard articles push it to ~600
      return { n_ctx: 2048 }
  }
}

// Called once per session, before the first item
export async function prepareClassifier(ctx, model) {
  if (model.runtime === 'rerank') {
    // ctx.rerank() crashes natively (Ember); the parallel path does not
    await ctx.parallel.enable({ n_parallel: 1, n_batch: RERANK_BATCH })
  }
  if (model.runtime === 'decide') {
    const decision = ctx.model?.decision
    if (!decision) throw new Error('Not a decision model (model.decision is missing)')
    if (decision.type === 'unknown') {
      throw new Error(`Decision model not supported: ${decision.error ?? 'unknown'}`)
    }
    return { decisionType: decision.type }
  }
  return {}
}

// bge-m3-zeroshot: rerank returns only the first of the two NLI logits.
// Ember fitted the scale (2.2) so that the sigmoid matches the desktop
// softmax over both logits on its 12-item bench.
const RERANK_LOGIT_SCALE = 2.2
// llama.rn reports a failed rerank as -1e6
const RERANK_MIN_VALID_LOGIT = -1e5
// These strings would be read as special tokens by the XLM-R tokenizer
const SPECIAL_TOKENS = /<\/?s>|<pad>|<unk>|<mask>/gi

export function rerankLogitToProbability(logit) {
  if (!Number.isFinite(logit) || logit <= RERANK_MIN_VALID_LOGIT) return NaN
  return 1 / (1 + Math.exp(-RERANK_LOGIT_SCALE * logit))
}

export function cleanForRerank(text) {
  return text.replace(SPECIAL_TOKENS, ' ')
}

const SEMIF_SYSTEM = 'あなたは文章を判定する分類器です。'

export function buildSemifMessages(premise, hypothesis) {
  return [
    { role: 'system', content: SEMIF_SYSTEM },
    {
      role: 'user',
      content:
        `文章:\n${premise}\n\n判定する内容:\n${hypothesis}\n\n` +
        '選択肢:\nA. 当てはまる\nB. 当てはまらない\n\n' +
        '選択肢の記号を A か B の 1 文字だけで答えてください。',
    },
  ]
}

function now() {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now()
}

// item: { premise, hypothesis, question, messages? }
// Returns { p, ms, raw } — p is NaN when the model gave no usable answer.
export async function classify(ctx, model, item) {
  if (model.runtime === 'semif') {
    const r = await judge(ctx, {
      messages: item.messages ?? buildSemifMessages(item.premise, item.hypothesis),
    })
    return { p: r.p, ms: r.ms, raw: { pA: r.pA, pB: r.pB, cacheN: r.cacheN, promptN: r.promptN } }
  }

  const start = now()
  if (model.runtime === 'decide') {
    const res = await ctx.decide({
      state: item.premise,
      questions: { match: { type: 'noul', instructions: item.question } },
    })
    const p = res?.answers?.match?.noul
    return {
      p: Number.isFinite(p) ? p : NaN,
      ms: now() - start,
      raw: { inputTokens: res?.usage?.input_tokens ?? null },
    }
  }

  if (model.runtime === 'rerank') {
    const { promise } = await ctx.parallel.rerank(cleanForRerank(item.premise), [
      cleanForRerank(item.hypothesis),
    ])
    const results = await promise
    const logit = results?.[0]?.score
    return { p: rerankLogitToProbability(logit), ms: now() - start, raw: { logit } }
  }

  throw new Error(`classify: unsupported runtime ${model.runtime}`)
}
