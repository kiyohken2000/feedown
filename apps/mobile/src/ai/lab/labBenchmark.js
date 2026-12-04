import { useCallback, useEffect, useRef, useState } from 'react'
import { useAi } from '../../contexts/AiContext'
import { FEEDOWN_LLM_MODELS } from '../models'
import {
  HY_MT2_TRANSLATION_MODEL,
  HY_MT2_SAMPLING,
  SEMIF_JUDGE_MODELS,
  LFM3_1_7B_MODEL,
  GEMMA4_E2B_MODEL,
  D1_DECISION_MODELS,
  BGE_M3_ZEROSHOT_MODEL,
  BGE_M3_EMBEDDING_MODEL,
  D1_2B_MODEL,
} from '../llama/models'
import { buildJudgeMessages } from '../llama/judge'
import { JUDGE_SYSTEM, JUDGE_RULE, JUDGE_FIXTURES } from '../llama/judgeFixtures'
import {
  DIGEST_PROMPTS,
  INTEREST_FIXTURES,
  GUARD_FIXTURES,
  FAVORITE_ARTICLES,
  NEW_ARTICLES,
  DIGEST_ARTICLES,
  GLOBAL_CHAT_QUESTIONS,
  articleText,
  globalChatPrompt,
  topicDigestPrompt,
} from '../llama/benchFixtures'
import { HIGHLIGHT_TOPICS } from '../decision/topics'
import { classify, contextParamsFor, prepareClassifier } from '../llama/classifiers'
import { runEmbeddingVariants } from '../llama/embedBench'

// 固定プロンプト 3 本 (summary 系モデル用)。reproducibility 優先で英語のみ、
// トークナイザ依存の言語差を排除する。
export const BENCHMARK_PROMPTS_SUMMARY = [
  {
    id: 'short',
    label: 'Short prompt',
    text:
      'Summarize in one sentence (under 30 words): React Native lets developers build native mobile apps using JavaScript and React, sharing most code between iOS and Android.',
  },
  {
    id: 'medium',
    label: 'Medium prompt',
    text:
      'Summarize the following article in 2 sentences:\n\n' +
      'A team at the European Space Agency announced this week that its experimental ion-thruster prototype completed a 72-hour continuous fire test in vacuum without degradation. ' +
      'The thruster operates at 12 kilowatts, delivers a specific impulse of 4,200 seconds, and reached 80 percent of its design thrust during the run. ' +
      'Engineers said the next milestone is a 1,000-hour endurance campaign starting in early autumn, with flight qualification targeted for a small cargo tug mission in 2028.',
  },
  {
    id: 'long',
    label: 'Long prompt',
    text:
      'Summarize the following article in 3 sentences:\n\n' +
      'Researchers at a coastal climate observatory published a five-year analysis of surface salinity in the eastern North Atlantic, finding a small but consistent freshening signal between 200 and 400 meters depth that they attribute to changes in winter mixed-layer ventilation. ' +
      'The study combined 1.4 million Argo float profiles with shipboard CTD casts from twelve research cruises, and used a new bias-correction model that the team trained on overlapping float-CTD pairs in the Iceland Basin. ' +
      'Lead author Dr. Helena Voss said the freshening corresponds to roughly 0.02 practical salinity units per decade, which is small in absolute terms but enough to shift the depth of the seasonal mixed layer by 8 to 15 meters under typical winter conditions. ' +
      'The paper argues that this redistribution of buoyancy affects how the subpolar gyre exchanges heat with the atmosphere, and may partly account for the unexpected weakening of deep convection that float data have recorded since 2021. ' +
      'Co-author Dr. Marcus Lindqvist cautioned that the signal is at the edge of the instrument noise floor for older float generations and that the eastern basin coverage remains thinner than the Labrador Sea. ' +
      'A follow-up campaign with two new autonomous gliders is planned for next year to fill the coverage gap and to attempt direct turbulence measurements during the deepest mixing events.',
  },
]

// 翻訳モデル用の固定プロンプト 3 本 (EN → JA)。decode 出力長がほぼ入力長に
// 比例するため summary 用より短めに設定 — 長尺だと benchmark 1 本で >20s
// かかり実用上の比較がしづらいため。
export const BENCHMARK_PROMPTS_TRANSLATION = [
  {
    id: 'short',
    label: 'Short prompt',
    text:
      'The morning fog over the harbor began to lift just after sunrise, revealing rows of small boats tied to the wooden pier.',
  },
  {
    id: 'medium',
    label: 'Medium prompt',
    text:
      'A research team at the university announced that their new battery prototype reached 92 percent of its design capacity after 1,500 charge cycles, which they say is roughly double the lifetime of comparable commercial cells. ' +
      'The team plans to publish a peer-reviewed paper later this year and is in early talks with two manufacturers about licensing the technology for use in consumer electronics.',
  },
  {
    id: 'long',
    label: 'Long prompt',
    text:
      'In a quiet coastal village on the northern edge of the prefecture, residents have spent the past decade rebuilding a traditional fishing port that had been damaged by a series of storms in the early 2010s. ' +
      'The reconstruction effort, funded largely through community donations and a small national grant, prioritized restoring the original wooden walkways and stone breakwaters rather than replacing them with concrete. ' +
      'Local historians argued that the original materials were better suited to the bay’s tidal patterns and that the restored port would attract more visitors interested in regional heritage. ' +
      'A small museum opened next to the harbor last spring, displaying tools, photographs, and oral histories collected from older fishermen who had worked the port in the postwar decades.',
  },
]

// 翻訳ターゲット言語 (Hy-MT2 prompt 構築用)。固定で日本語 — 比較のため
// targetLang を benchmark 中に変えない。
const BENCHMARK_TRANSLATION_TARGET = 'Japanese'

function buildHyMt2PromptText(sourceText) {
  return `Translate the following text into ${BENCHMARK_TRANSLATION_TARGET}. Note that you should **only output the translated result without any additional explanation**:\n\n${sourceText}`
}

const EXECUTORCH_GENERATION_CONFIG = {
  temperature: 0.3,
  topP: 0.6,
  minP: 0.1,
}

// Benchmark 対象モデル一覧 (canonical)。Lab 画面はこのリストから
// ダウンロード済みのものだけを表示する。
//   backend: 'executorch' | 'llama.rn'
//   kind:    'summary' | 'translation' | 'judge' | 'embed'
//            — 'summary' は生成モデル。流すテスト (BENCH_TESTS) は画面で選ぶ
//
// judge = 「当てはまるか」の判定 (src/ai/llama/classifiers.js)。生成速度では
// なく正解数と確率の分布を見る。embed = 埋め込みでお気に入りに近い新着を
// 並べる。judge / embed と LFM3 は Lab 画面からだけ DL する。

// 生成モデルに流すテスト。1 モデル 1 行のまま、どれを流すかを画面で選ぶ。
//   summary — 英語の要約 3 本 (速度の比較、verdict 付き)
//   digest  — 記事 30 件を渡す長い入力 (今日のまとめと一覧からの検索)。出力を読む
//   digest2 — 2 段階の今日のまとめ (#29): d1 2B で記事を話題に分け、話題ごとに
//             その記事だけを渡して 2〜3 行でまとめさせる
//   chat    — 全体チャット段階 A: 30 件の一覧に対する質問 (答えが無い質問を含む)
export const BENCH_TESTS = [
  { id: 'summary', label: 'Summary prompts' },
  { id: 'digest', label: 'Digest prompts' },
  { id: 'digest2', label: 'Digest (2-step)' },
  { id: 'chat', label: 'Global chat' },
]

// Tests whose output is kept and shown (quality is read, not scored)
export const OUTPUT_TESTS = new Set(['digest', 'digest2', 'chat'])

// topicGroups: from groupByTopic (only needed for digest2)
export function promptsForTests(tests, { topicGroups = [] } = {}) {
  return tests.flatMap((t) => {
    if (t === 'digest') return DIGEST_PROMPTS.map((p) => ({ ...p, test: t }))
    if (t === 'chat') {
      return GLOBAL_CHAT_QUESTIONS.map((q) => ({
        id: q.id,
        label: q.question,
        text: globalChatPrompt(q.question),
        expect: q.expect,
        maxTokens: 300,
        test: t,
      }))
    }
    if (t === 'digest2') {
      return topicGroups.map((g) => ({
        id: `topic-${g.key}`,
        label: `${g.label} (${g.articles.length})`,
        text: topicDigestPrompt(g.label, g.articles),
        expect: g.articles.map((a) => a.title).join(' / '),
        maxTokens: 200,
        test: t,
      }))
    }
    return BENCHMARK_PROMPTS_SUMMARY.map((p) => ({ ...p, test: 'summary' }))
  })
}

// Step 1 of the two-step digest: the topic each digest article belongs to,
// from a d1 2B `choice` over the fixed highlight topics plus "other".
export const DIGEST_TOPIC_CRITERIA = Object.fromEntries([
  ...HIGHLIGHT_TOPICS.map((t) => [t.key, t.question.replace(/^この記事は/, '').replace(/の話題ですか？$/, '')]),
  ['other', 'どれにも当てはまらない'],
])

export function groupByTopic(assignments) {
  const groups = new Map()
  for (const { article, key } of assignments) {
    if (!key || key === 'other') continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(article)
  }
  return [...groups.entries()]
    .map(([key, articles]) => ({ key, label: DIGEST_TOPIC_CRITERIA[key], articles }))
    .sort((a, b) => b.articles.length - a.articles.length)
}

// 前の結果に今回の結果を重ねる。今回流さなかったテストの結果は残す
export function mergeGenerationResult(prev, next, tests) {
  if (!prev?.prompts || next?.judge || next?.embed) return next
  const kept = prev.prompts.filter((p) => !tests.includes(p.test ?? 'summary'))
  return { ...next, prompts: [...kept, ...(next.prompts ?? [])] }
}

// プロンプトをテストごとに分ける (旧形式の結果は test が無いので summary)
export function promptsByTest(result) {
  const out = {}
  for (const p of result?.prompts ?? []) {
    const t = p.test ?? 'summary'
    ;(out[t] ??= []).push(p)
  }
  return out
}

const judgeRow = (m, notes) => ({
  id: m.id,
  displayName: m.displayName,
  notes: `${notes} (${(m.expectedBytes / 1024 ** 3).toFixed(2)} GB)`,
  llamaModel: m,
  backend: 'llama.rn',
  kind: 'judge',
})

// LFM3 is in FEEDOWN_LLM_MODELS too (engine llama_rn); it has its own
// llama.rn rows below, so only the executorch models go here
const executorchRows = FEEDOWN_LLM_MODELS.filter((m) => m.executorchModel).map((m) => ({
  id: m.id,
  displayName: m.displayName,
  notes: m.notes,
  executorchModel: m.executorchModel,
  backend: 'executorch',
  kind: 'summary',
}))

const lfm3Row = {
  id: LFM3_1_7B_MODEL.id,
  displayName: LFM3_1_7B_MODEL.displayName,
  notes: 'General LLM candidate on llama.rn (1.02 GB)',
  llamaModel: LFM3_1_7B_MODEL,
  backend: 'llama.rn',
  kind: 'summary',
}

const gemma4Row = {
  id: GEMMA4_E2B_MODEL.id,
  displayName: GEMMA4_E2B_MODEL.displayName,
  notes: 'Generation candidate for 8 GB+ phones, llama.rn (2.89 GB)',
  llamaModel: GEMMA4_E2B_MODEL,
  backend: 'llama.rn',
  kind: 'summary',
}

export const ALL_BENCHMARK_MODELS = [
  ...executorchRows,
  lfm3Row,
  gemma4Row,
  {
    id: HY_MT2_TRANSLATION_MODEL.id,
    displayName: HY_MT2_TRANSLATION_MODEL.displayName,
    notes: 'Translation specialist (1.13 GB)',
    llamaModel: HY_MT2_TRANSLATION_MODEL,
    backend: 'llama.rn',
    kind: 'translation',
  },
  ...D1_DECISION_MODELS.map((m) => judgeRow(m, 'Decision model, decide()')),
  judgeRow(BGE_M3_ZEROSHOT_MODEL, 'NLI zero-shot, rerank()'),
  ...SEMIF_JUDGE_MODELS.map((m) => judgeRow(m, 'SemIf one-token judge')),
  {
    id: BGE_M3_EMBEDDING_MODEL.id,
    displayName: BGE_M3_EMBEDDING_MODEL.displayName,
    notes: 'Favorites → similar new articles (0.41 GB)',
    llamaModel: BGE_M3_EMBEDDING_MODEL,
    backend: 'llama.rn',
    kind: 'embed',
  },
]

export function getBenchmarkModelById(id) {
  return ALL_BENCHMARK_MODELS.find((m) => m.id === id) ?? null
}

// ネイティブクラッシュの直前のログが Metro に届くよう、log 後に少し待つ。
async function flushLog(msg) {
  console.log(msg)
  await new Promise((r) => setTimeout(r, 200))
}

// performance.now() は React Native でも利用可能 (Hermes)。
function now() {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now()
}

// ---- Verdict ---------------------------------------------------------------

// avg decode rate (chars/sec) + long-prompt TTFT で snappy/good/slow/poor の
// 4 段階で評価。summary と translation で閾値を分ける — translation は
// decode 量が出力長に比例するため decode rate を重視、TTFT は無視。
//
// 閾値は A15 (iPhone 13 mini) で実測した LFM2.5 1.2B の感触に合わせている:
//   - LFM2.5 1.2B: ~200 ch/s decode、long prompt TTFT ~3s → 'good'
//   - Qwen3 0.6B:  ~280 ch/s decode、long prompt TTFT ~2s → 'snappy'/'good'
//   - 2B 級:       ~80 ch/s decode、long prompt TTFT ~8s → 'slow'
//
// 必要に応じて将来 calibration し直す。
export function evaluateResult(result, kind = 'summary') {
  if (kind === 'judge') return evaluateJudgeResult(result)
  if (kind === 'embed') return evaluateEmbedResult(result)
  if (kind === 'digest') return evaluateDigestResult(result)
  const prompts = result?.prompts ?? []
  if (prompts.length === 0) {
    return { tier: 'unknown', label: 'No data', detail: '' }
  }
  const avgRate =
    prompts.reduce((s, p) => s + (p.charsPerSec ?? 0), 0) / prompts.length
  const longPrompt = prompts.find((p) => p.promptId === 'long')
  const longTtftMs = longPrompt?.ttftMs ?? 0

  if (kind === 'translation') {
    // 翻訳: decode rate を主指標 (article 全体翻訳の体感が出力長で決まる)
    if (avgRate >= 150) {
      return {
        tier: 'snappy',
        label: '✓ Snappy',
        detail: 'Real-time feel for paragraph-by-paragraph translation.',
      }
    }
    if (avgRate >= 80) {
      const sec = Math.round(5000 / avgRate)
      return {
        tier: 'good',
        label: '✓ Practical',
        detail: `Practical for full-article translation (~${sec}s for a 5000-char article).`,
      }
    }
    if (avgRate >= 40) {
      const sec = Math.round(5000 / avgRate)
      return {
        tier: 'slow',
        label: '△ Usable but slow',
        detail: `Expect ~${sec}s for a 5000-char article. OK for short reads, painful for long ones.`,
      }
    }
    // poor tier: 数字は厳しいが「翻訳専用モデルとしての唯一の選択肢」
    // という現実を踏まえて wording は dismissive にしない。Hy-MT2 は
    // 速度より品質を優先するユーザ向けに feedown が出荷している。
    const sec = avgRate > 0 ? Math.round(5000 / avgRate) : 0
    const mins = (sec / 60).toFixed(1)
    return {
      tier: 'poor',
      label: '✗ Too slow',
      detail: `Slow throughput — expect ~${mins} min for a 5000-char article. Acceptable only if translation quality matters more than speed.`,
    }
  }

  // summary: long-prompt TTFT (prefill) と avg decode の AND 評価
  if (avgRate >= 200 && longTtftMs <= 2500) {
    return {
      tier: 'snappy',
      label: '✓ Snappy',
      detail: 'Instant summaries — sub-3s first response with real-time decode.',
    }
  }
  // 'good' 閾値は元々 100 ch/s だったが、Qwen 3 - 0.6B (108 ch/s) と
  // Qwen 3.5 - 0.8B (99.9 ch/s) のように体感同等のモデルが境界線で
  // 割れていたため 90 ch/s に下げた。実機検証ベース (iPhone 13 mini)。
  if (avgRate >= 90 && longTtftMs <= 6000) {
    return {
      tier: 'good',
      label: '✓ Practical',
      detail: `Comfortable tap-and-wait. ~${(longTtftMs / 1000).toFixed(1)}s to first word, decode at ~${Math.round(avgRate / 4)} tok/s.`,
    }
  }
  if (avgRate >= 50 || longTtftMs <= 15000) {
    return {
      tier: 'slow',
      label: '△ Usable but slow',
      detail: `Long articles take ${(longTtftMs / 1000).toFixed(1)}s+ to start. Consider a smaller model for snappier UX.`,
    }
  }
  return {
    tier: 'poor',
    label: '✗ Too slow',
    detail:
      'Too slow for practical daily use on this device. Try a smaller model.',
  }
}

// judge: 正解数と確率の飽和度で評価する。デスクトップ実測 (handoff §4) では
// 「該当 0.97–0.99 / 非該当 0.01–0.24 / 境界 0.45–0.54」が使える分布、
// 「全件 0 か 1」が飽和 (閾値が効かない)、「ほぼ全件該当」が yes バイアス。
// 飽和判定は p が 0.02–0.98 の外にある件数で見る。
// items: [{ expected: boolean, p, ms }]
export function summarizeJudgeItems(items) {
  const total = items.length
  const valid = items.filter((it) => Number.isFinite(it.p))
  const correct = items.filter((it) => it.correct).length
  return {
    total,
    correct,
    invalid: total - valid.length,
    saturated: valid.filter((it) => it.p <= 0.02 || it.p >= 0.98).length,
    predictedYes: valid.filter((it) => it.p >= 0.5).length,
    // 該当なのに外した数。ガードでは「書いてあるのに無いと言う」誤り
    missed: items.filter((it) => it.expected && it.p < 0.5).length,
    falseHits: items.filter((it) => !it.expected && it.p >= 0.5).length,
    avgMs: total > 0 ? items.reduce((s, it) => s + (it.ms ?? 0), 0) / total : 0,
  }
}

// 旧形式 (judge.items、expected は 'A' / 'B') の保存結果も 1 セットとして読む
export function judgeSetsOf(result) {
  const j = result?.judge ?? {}
  if (Array.isArray(j.sets)) return j.sets
  if (Array.isArray(j.items)) {
    return [
      {
        id: 'politics',
        label: 'SemIf (political insults)',
        items: j.items.map((it) => ({ ...it, expected: it.expected === 'A' })),
      },
    ]
  }
  return []
}

function evaluateJudgeResult(result) {
  const sets = judgeSetsOf(result)
  const all = sets.flatMap((s) => s.items)
  if (all.length === 0) {
    return {
      tier: 'unknown',
      label: result?.judge?.error ? '✗ Failed' : 'No data',
      detail: result?.judge?.error ?? '',
    }
  }
  const sum = summarizeJudgeItems(all)
  const perSet = sets
    .map((s) => {
      const x = summarizeJudgeItems(s.items)
      return `${s.id} ${x.correct}/${x.total}`
    })
    .join(' · ')
  const label = `${perSet} · ${Math.round(sum.avgMs)} ms/item`

  if (sum.invalid > 0) {
    return {
      tier: 'poor',
      label: `✗ ${label}`,
      detail: `${sum.invalid} item(s) returned no probability.`,
    }
  }
  const rate = sum.correct / sum.total
  if (rate <= 0.6) {
    const bias =
      sum.predictedYes >= sum.total * 0.8
        ? ' Almost everything judged as matching (yes bias).'
        : ''
    return { tier: 'poor', label: `✗ ${label}`, detail: `Accuracy too low for a filter.${bias}` }
  }
  const spread = `${sum.saturated}/${sum.total} saturated, ${sum.missed} missed, ${sum.falseHits} false hits`
  if (sum.saturated >= sum.total - 1) {
    return {
      tier: 'slow',
      label: `△ ${label}`,
      detail: `Probabilities saturate at 0/1 — a threshold cannot separate borderline cases (${spread}).`,
    }
  }
  return {
    tier: rate >= 0.9 ? 'snappy' : 'good',
    label: `✓ ${label}`,
    detail: `${spread}. Pick a threshold from the per-item p values.`,
  }
}

// embed: 上位 k 件 (新着 50 件の 10%) に正解が何件入ったか
function evaluateEmbedResult(result) {
  const e = result?.embed
  const variants = e?.variants ?? []
  if (variants.length === 0) {
    return { tier: 'unknown', label: e?.error ? '✗ Failed' : 'No data', detail: e?.error ?? '' }
  }
  const best = variants.reduce((a, b) => (b.hits > a.hits ? b : a))
  const label = variants.map((v) => `${v.key} ${v.hits}/${v.k}`).join(' · ')
  return {
    tier: best.precision >= 0.8 ? 'snappy' : best.precision >= 0.6 ? 'good' : 'poor',
    label: `${best.precision >= 0.6 ? '✓' : '✗'} ${label}`,
    detail: `Top ${best.k} of ${e.newCount} new articles; ${Math.round(e.msPerItem)} ms per embedding, ${e.dims} dims.`,
  }
}

// digest: 品質は出力を読んで判断する。ここでは速さだけ並べる
function evaluateDigestResult(result) {
  const prompts = result?.prompts ?? []
  if (prompts.length === 0) {
    return { tier: 'unknown', label: result?.error ? '✗ Failed' : 'No data', detail: result?.error ?? '' }
  }
  const label = prompts
    .map((p) => `${p.promptId}: TTFT ${(p.ttftMs / 1000).toFixed(1)}s / total ${(p.totalMs / 1000).toFixed(1)}s`)
    .join(' · ')
  return { tier: 'unknown', label, detail: 'Read the outputs below for quality.' }
}

// ---- Runner ----------------------------------------------------------------

// useLLM が公開する response (streaming string)、isGenerating、isReady を
// 監視して executorch backend の cold load / TTFT / decode を測る。
// llama.rn backend は ctx.completion の partial callback で直接測る。
export function useBenchmarkRunner() {
  const { llm, selectedModel, updateSettings, runWithLlamaRn } = useAi()
  // The general LLM switches engine with the selected model (executorch or
  // llama.rn), and `llm` is a different object afterwards: read it through a
  // ref, or a run that switched models calls the released one
  const llmRef = useRef(llm)
  llmRef.current = llm
  const [phase, setPhase] = useState('idle') // idle | loading | running | done | error | cancelled
  const [progress, setProgress] = useState(null) // { promptIdx, total } | null
  const stateRef = useRef(null)
  // cancel フラグ。cancel() で立て、reset() で下ろす。runBenchmark の
  // 各ループ境界で参照して早期 break する (mid-generation の中断は
  // executorch のみ llm.interrupt() で可能、llama.rn は次プロンプトまで待つ)
  const cancelRef = useRef(false)

  // executorch: response 監視 (TTFT + char 数)
  useEffect(() => {
    const s = stateRef.current
    if (!s || !s.runActive) return
    const len = llm.response ? llm.response.length : 0
    if (s.firstTokenAt === null && len > 0) {
      s.firstTokenAt = now()
    }
    if (len > 0) {
      s.lastLength = len
      s.lastText = llm.response
    }
  }, [llm.response])

  // executorch: 生成完了検知
  useEffect(() => {
    const s = stateRef.current
    if (!s || !s.runActive) return
    if (llm.isGenerating) {
      s.sawGenerating = true
    } else if (s.sawGenerating) {
      s.runActive = false
      s.resolveRun && s.resolveRun()
    }
  }, [llm.isGenerating])

  // executorch: モデル ready 検知 (cold load 計測)
  useEffect(() => {
    const s = stateRef.current
    if (!s || !s.waitingForReady) return
    if (llm.isReady) {
      s.waitingForReady = false
      const ms = now() - s.coldLoadStart
      s.resolveColdLoad && s.resolveColdLoad(ms)
    }
  }, [llm.isReady])

  // executorch backend 用の benchmark
  const runExecutorchBenchmark = useCallback(
    async (targetModel, tests = ['summary'], extras = {}) => {
      setPhase('loading')
      setProgress(null)

      let coldLoadMs = 0
      const modelId = targetModel.id
      const prompts = promptsForTests(tests, extras)
      // Read the current LLM: a d1 session for the 2-step digest may have
      // just released it
      const needsSwap = selectedModel?.id !== modelId
      const needsLoad = !llmRef.current.isReady

      if (needsSwap || needsLoad) {
        const coldPromise = new Promise((resolve) => {
          stateRef.current = {
            waitingForReady: true,
            coldLoadStart: now(),
            resolveColdLoad: resolve,
          }
        })
        await updateSettings({
          selectedModelId: modelId,
          downloadEnabled: true,
        })
        coldLoadMs = await coldPromise
        stateRef.current = null
      }

      if (cancelRef.current) {
        setPhase('cancelled')
        setProgress(null)
        return {
          modelId: targetModel.id,
          coldLoadMs,
          prompts: [],
          runAt: Date.now(),
          cancelled: true,
        }
      }

      setPhase('running')
      const promptResults = []
      for (let i = 0; i < prompts.length; i++) {
        if (cancelRef.current) break
        const prompt = prompts[i]
        setProgress({ promptIdx: i, total: prompts.length, label: prompt.label })

        const runPromise = new Promise((resolve) => {
          stateRef.current = {
            runActive: true,
            sawGenerating: false,
            startedAt: now(),
            firstTokenAt: null,
            lastLength: 0,
            lastText: '',
            resolveRun: () => {
              const s = stateRef.current
              if (!s) return resolve(null)
              const ended = now()
              const ttftMs =
                s.firstTokenAt !== null
                  ? s.firstTokenAt - s.startedAt
                  : ended - s.startedAt
              const totalMs = ended - s.startedAt
              const decodeMs = Math.max(0, totalMs - ttftMs)
              const chars = s.lastLength
              resolve({
                promptId: prompt.id,
                label: prompt.label,
                ttftMs,
                totalMs,
                decodeMs,
                chars,
                charsPerSec: decodeMs > 0 ? chars / (decodeMs / 1000) : 0,
                test: prompt.test,
                // digest は出力を読んで質を見る
                ...(OUTPUT_TESTS.has(prompt.test)
                  ? { output: s.lastText, expect: prompt.expect ?? null }
                  : {}),
              })
            },
          }
        })

        try {
          llmRef.current.configure({ generationConfig: EXECUTORCH_GENERATION_CONFIG })
        } catch {
          /* configure 失敗は致命ではない */
        }

        llmRef.current
          .generate([{ role: 'user', content: prompt.text }])
          .catch((err) => {
            console.warn('[benchmark] generate failed:', err?.message ?? err)
            const s = stateRef.current
            if (s?.runActive) {
              s.runActive = false
              s.resolveRun && s.resolveRun()
            }
          })

        const result = await runPromise
        // cancel 中の interrupt() で抜けた部分結果は捨てる (TTFT/decode が
        // 信用できない数字になっているため)
        if (result && !cancelRef.current) promptResults.push(result)
        stateRef.current = null
      }

      const cancelled = cancelRef.current
      setPhase(cancelled ? 'cancelled' : 'done')
      setProgress(null)
      return {
        modelId: targetModel.id,
        coldLoadMs,
        prompts: promptResults,
        runAt: Date.now(),
        cancelled,
      }
    },
    [llm, selectedModel, updateSettings],
  )

  // llama.rn backend 用の benchmark。runWithLlamaRn の onSession 内で全
  // プロンプトを逐次実行し、ctx.completion の partial callback で TTFT を
  // 測る。translation は Hy-MT2 の翻訳プロンプト、summary / digest は
  // executorch と同じプロンプトをそのまま user ターンに入れる。
  const runLlamaRnBenchmark = useCallback(
    async (targetModel, tests = ['summary'], extras = {}) => {
      setPhase('loading')
      setProgress(null)

      const overallStart = now()
      let coldLoadMs = 0
      let error = null
      const promptResults = []
      const llamaModel = targetModel.llamaModel ?? HY_MT2_TRANSLATION_MODEL
      const sampling = llamaModel.sampling ?? HY_MT2_SAMPLING
      const kind = targetModel.kind
      const prompts =
        kind === 'translation'
          ? BENCHMARK_PROMPTS_TRANSLATION.map((p) => ({ ...p, test: 'translation' }))
          : promptsForTests(tests, extras)
      const toMessage = (prompt) =>
        kind === 'translation' ? buildHyMt2PromptText(prompt.text) : prompt.text
      await flushLog(`[benchmark] loading ${llamaModel.id} (${kind})`)

      try {
        await runWithLlamaRn({
          model: llamaModel,
          // digest は記事 30 件 (~2,000 字) + 出力。長い入力を確かめるため広めに取る
          contextParams: { n_ctx: tests.includes('digest') || tests.includes('chat') ? 8192 : 4096 },
          onSession: async (ctx) => {
            // cold load は runWithLlamaRn 内部の 400ms swap + initLlama 込み
            coldLoadMs = now() - overallStart
            await flushLog(`[benchmark] ctx ready in ${Math.round(coldLoadMs)} ms · ${ctx.model?.desc ?? ''}`)
            if (cancelRef.current) return
            setPhase('running')

            for (let i = 0; i < prompts.length; i++) {
              if (cancelRef.current) break
              const prompt = prompts[i]
              setProgress({ promptIdx: i, total: prompts.length, label: prompt.label })
              const start = now()
              let firstTokenAt = null

              const completion = await ctx.completion(
                {
                  messages: [{ role: 'user', content: toMessage(prompt) }],
                  // 入力長 ~ 出力長 を想定、固定上限。短すぎると途中で切れ
                  // て decode rate が過大評価される。
                  n_predict: prompt.maxTokens ?? 1024,
                  temperature: sampling.temperature,
                  top_p: sampling.top_p,
                  top_k: sampling.top_k,
                  penalty_repeat: sampling.penalty_repeat,
                  enable_thinking: false,
                  // <|im_end|> は LFM 系の終了トークン
                  stop: ['</s>', '<|endoftext|>', '<end_of_turn>', '<|eos|>', '<|im_end|>'],
                },
                () => {
                  if (firstTokenAt === null) firstTokenAt = now()
                },
              )
              const ended = now()
              const text = (completion?.text ?? completion?.content ?? '').trim()
              const ttftMs =
                firstTokenAt !== null ? firstTokenAt - start : ended - start
              const totalMs = ended - start
              const decodeMs = Math.max(0, totalMs - ttftMs)
              const chars = text.length
              const t = completion?.timings ?? {}
              await flushLog(
                `[benchmark] ${prompt.id}: prompt ${t.prompt_n ?? '?'} tok, predicted ${t.predicted_n ?? '?'} tok, stopped ${completion?.stopped_eos ? 'eos' : completion?.stopped_word ? `word ${JSON.stringify(completion.stopping_word)}` : completion?.stopped_limit ? 'limit' : '?'}\n${text}`,
              )

              // cancel 中に終わった prompt の結果も部分計測としては
              // 有効だが、次イテレーションの先頭 cancelRef チェックで抜ける
              promptResults.push({
                promptId: prompt.id,
                label: prompt.label,
                ttftMs,
                totalMs,
                decodeMs,
                chars,
                charsPerSec: decodeMs > 0 ? chars / (decodeMs / 1000) : 0,
                test: prompt.test,
                promptTokens: t.prompt_n ?? null,
                predictedTokens: t.predicted_n ?? null,
                stoppedAtLimit: !!completion?.stopped_limit,
                ...(kind === 'translation' ? {} : { output: text, expect: prompt.expect ?? null }),
              })
            }
            return promptResults
          },
        })
      } catch (err) {
        error = err?.message ?? String(err)
        console.warn('[benchmark] llama.rn run failed:', error)
      }

      const cancelled = cancelRef.current
      setPhase(cancelled ? 'cancelled' : 'done')
      setProgress(null)
      return {
        modelId: targetModel.id,
        coldLoadMs,
        prompts: promptResults,
        error,
        runAt: Date.now(),
        cancelled,
      }
    },
    [runWithLlamaRn],
  )

  // 「当てはまるか」の判定ベンチ。同じフィクスチャを semif / decide / rerank
  // の各方式で流し、正解数・1 件あたりの時間・確率の広がりを比べる
  // (docs/llama-rn-post-merge-plan.md フェーズ G 手順 6・9)。
  //   politics — 既存の SemIf 12 件 (5ch の書き込み、政治の罵倒)
  //   interest — 関心 (ローカルLLM / 宇宙開発) に記事が当てはまるか 20 件
  //   guard    — 質問の答えが記事に書かれているか 20 件 (記事チャットのガード)
  const runJudgeBenchmark = useCallback(
    async (targetModel) => {
      setPhase('loading')
      setProgress(null)

      const overallStart = now()
      let coldLoadMs = 0
      let error = null
      let decisionType = null
      const llamaModel = targetModel.llamaModel
      const sets = [
        {
          id: 'politics',
          label: 'SemIf (political insults)',
          fixtures: JUDGE_FIXTURES.map((fx) => ({
            id: fx.id,
            premise: fx.body,
            hypothesis: 'この書き込みは、政治の話題で他人を罵倒している。',
            question: 'この書き込みは、政治の話題で他人を罵倒していますか？',
            // semif は従来のプロンプトのまま (過去の結果と比べるため)
            messages: buildJudgeMessages({ system: JUDGE_SYSTEM, rule: JUDGE_RULE, body: fx.body }),
            expected: fx.expected === 'A',
            note: fx.note ?? null,
          })),
        },
        { id: 'interest', label: 'Interest match', fixtures: INTEREST_FIXTURES },
        { id: 'guard', label: 'Chat guard (answer in article?)', fixtures: GUARD_FIXTURES },
      ]
      const resultSets = []
      await flushLog(`[judge] loading ${llamaModel.id} (${llamaModel.runtime})`)

      try {
        await runWithLlamaRn({
          model: llamaModel,
          contextParams: contextParamsFor(llamaModel),
          onSession: async (ctx) => {
            coldLoadMs = now() - overallStart
            await flushLog(`[judge] ctx ready in ${Math.round(coldLoadMs)} ms · ${ctx.model?.desc ?? ''}`)
            if (cancelRef.current) return
            const info = await prepareClassifier(ctx, llamaModel)
            decisionType = info.decisionType ?? null
            if (decisionType) await flushLog(`[judge] decision type ${decisionType}`)
            setPhase('running')

            for (const set of sets) {
              const items = []
              resultSets.push({ id: set.id, label: set.label, items })
              for (let i = 0; i < set.fixtures.length; i++) {
                if (cancelRef.current) return
                setProgress({ promptIdx: i, total: set.fixtures.length, setId: set.id })
                const fx = set.fixtures[i]
                await flushLog(`[judge] ${set.id} #${fx.id} start`)
                const r = await classify(ctx, llamaModel, fx)
                const correct = Number.isFinite(r.p) && (r.p >= 0.5) === fx.expected
                console.log(
                  `[judge] ${set.id} #${fx.id} exp ${fx.expected ? 'yes' : 'no'} p=${r.p} ${Math.round(r.ms)} ms ${JSON.stringify(r.raw)}`,
                )
                items.push({
                  id: fx.id,
                  expected: fx.expected,
                  note: fx.note ?? null,
                  p: r.p,
                  ms: r.ms,
                  correct,
                  raw: r.raw,
                })
              }
            }
          },
        })
      } catch (err) {
        error = err?.message ?? String(err)
        console.warn('[benchmark] judge run failed:', error)
      }

      const cancelled = cancelRef.current
      setPhase(cancelled ? 'cancelled' : 'done')
      setProgress(null)
      return {
        modelId: targetModel.id,
        coldLoadMs,
        prompts: [],
        judge: { runtime: llamaModel.runtime, decisionType, sets: resultSets, error },
        runAt: Date.now(),
        cancelled,
      }
    },
    [runWithLlamaRn],
  )

  // 埋め込みベンチ (手順 7)。お気に入り 10 件と新着 50 件を埋め込み、
  // 新着をお気に入りとの近さで並べて、上位 10% に正解が何件入るかを見る。
  const runEmbedBenchmark = useCallback(
    async (targetModel) => {
      setPhase('loading')
      setProgress(null)

      const overallStart = now()
      let coldLoadMs = 0
      let embed = null
      let error = null
      const llamaModel = targetModel.llamaModel
      const texts = [...FAVORITE_ARTICLES, ...NEW_ARTICLES].map(articleText)
      await flushLog(`[embed] loading ${llamaModel.id}`)

      try {
        await runWithLlamaRn({
          model: llamaModel,
          contextParams: contextParamsFor(llamaModel),
          onSession: async (ctx) => {
            coldLoadMs = now() - overallStart
            await flushLog(`[embed] ctx ready in ${Math.round(coldLoadMs)} ms · ${ctx.model?.desc ?? ''}`)
            if (cancelRef.current) return
            setPhase('running')
            const vecs = []
            let totalMs = 0
            for (let i = 0; i < texts.length; i++) {
              if (cancelRef.current) return
              setProgress({ promptIdx: i, total: texts.length })
              const start = now()
              const { embedding } = await ctx.embedding(texts[i])
              totalMs += now() - start
              vecs.push(embedding)
            }
            const favVecs = vecs.slice(0, FAVORITE_ARTICLES.length)
            const newVecs = vecs.slice(FAVORITE_ARTICLES.length)
            // 上位 10% = 新着 50 件中 5 件
            const k = Math.max(1, Math.round(NEW_ARTICLES.length * 0.1))
            embed = {
              dims: vecs[0]?.length ?? 0,
              msPerItem: totalMs / texts.length,
              newCount: NEW_ARTICLES.length,
              variants: runEmbeddingVariants(NEW_ARTICLES, favVecs, newVecs, k),
            }
            await flushLog('[embed] ' + JSON.stringify(embed))
          },
        })
      } catch (err) {
        error = err?.message ?? String(err)
        console.warn('[benchmark] embed run failed:', error)
      }

      const cancelled = cancelRef.current
      setPhase(cancelled ? 'cancelled' : 'done')
      setProgress(null)
      return {
        modelId: targetModel.id,
        coldLoadMs,
        prompts: [],
        embed: embed ?? { error, variants: [] },
        runAt: Date.now(),
        cancelled,
      }
    },
    [runWithLlamaRn],
  )

  // Step 1 of the 2-step digest, done once per screen visit: the grouping
  // does not depend on the generation model being measured
  const topicGroupsRef = useRef(null)
  const getTopicGroups = useCallback(async () => {
    if (topicGroupsRef.current) return topicGroupsRef.current
    const assignments = []
    await flushLog('[digest2] sorting the 30 articles into topics with d1 2B')
    await runWithLlamaRn({
      model: D1_2B_MODEL,
      contextParams: contextParamsFor(D1_2B_MODEL),
      onSession: async (ctx) => {
        await prepareClassifier(ctx, D1_2B_MODEL)
        await flushLog(`[digest2] decision ${JSON.stringify(ctx.model?.decision)}`)
        setPhase('running')
        for (let i = 0; i < DIGEST_ARTICLES.length; i++) {
          if (cancelRef.current) return
          setProgress({ promptIdx: i, total: DIGEST_ARTICLES.length, label: 'sorting into topics (d1 2B)' })
          const article = DIGEST_ARTICLES[i]
          const start = now()
          const res = await ctx.decide({
            state: `${article.title}\n${article.summary}`,
            questions: {
              topic: { type: 'choice', instructions: 'この記事の話題はどれですか？', criteria: DIGEST_TOPIC_CRITERIA },
            },
          })
          const answer = res?.answers?.topic
          assignments.push({ article, key: answer?.choice ?? null })
          console.log(`[digest2] ${article.id} → ${answer?.choice} (${answer?.confidence?.toFixed?.(2)}) ${Math.round(now() - start)} ms ${article.title}`)
        }
      },
    })
    const groups = groupByTopic(assignments)
    if (!cancelRef.current) topicGroupsRef.current = groups
    return groups
  }, [runWithLlamaRn])

  const runBenchmark = useCallback(
    async (targetModel, { tests = ['summary'] } = {}) => {
      if (!targetModel) return null
      try {
        const extras = {}
        let topicGroups = null
        if (targetModel.kind === 'summary' && tests.includes('digest2')) {
          topicGroups = await getTopicGroups()
          extras.topicGroups = topicGroups
        }
        const withGroups = (r) =>
          r && topicGroups
            ? { ...r, topicGroups: topicGroups.map((g) => ({ label: g.label, ids: g.articles.map((a) => a.id) })) }
            : r
        if (targetModel.kind === 'judge') {
          return await runJudgeBenchmark(targetModel)
        }
        if (targetModel.kind === 'embed') {
          return await runEmbedBenchmark(targetModel)
        }
        if (targetModel.backend === 'llama.rn') {
          return withGroups(await runLlamaRnBenchmark(targetModel, tests, extras))
        }
        return withGroups(await runExecutorchBenchmark(targetModel, tests, extras))
      } catch (err) {
        console.warn('[benchmark] runBenchmark threw:', err?.message ?? err)
        stateRef.current = null
        setPhase('error')
        setProgress(null)
        return null
      }
    },
    [runExecutorchBenchmark, runLlamaRnBenchmark, runJudgeBenchmark, runEmbedBenchmark, getTopicGroups],
  )

  const reset = useCallback(() => {
    stateRef.current = null
    cancelRef.current = false
    setPhase('idle')
    setProgress(null)
  }, [])

  // 実行中の benchmark を中断する。executorch は in-flight generate を
  // llm.interrupt() で即座に止め、llama.rn は次プロンプトでループを抜ける
  // (mid-completion の中断 API は未公開)。
  const cancel = useCallback(() => {
    cancelRef.current = true
    try {
      const current = llmRef.current
      if (current?.isGenerating && typeof current.interrupt === 'function') {
        current.interrupt()
      }
    } catch (e) {
      console.warn('[benchmark] interrupt failed:', e?.message ?? e)
    }
  }, [llm])

  return { phase, progress, runBenchmark, reset, cancel }
}
