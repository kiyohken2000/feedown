// Benchmark score (0-100) and tier for the user-facing Benchmark screen.
// Same idea as Ember's lib/benchmarkScore.js: speeds differ by orders of
// magnitude, so each is turned into points on a log scale and averaged.
// Accuracy is a property of the model, not the device, so it is shown but
// not scored. Lighter models score higher: compare a model with itself on
// other devices, not models with each other.
//
// Changing the constants makes old scores incomparable; don't, lightly.

// Full marks: generation 128 tokens/s, prompt reading 2048 tokens/s (Ember's
// values, picked on iPhone Air / A19 Pro so the fastest model isn't capped)
const FULL_GENERATION_PER_SEC = 128
const FULL_PROMPT_PER_SEC = 2048
// One decision: 100 ms = 100 points, 10 s = 0
const FULL_DECISION_MS = 100
const ZERO_DECISION_MS = 10000
// One embedding: 10 ms = 100 points, 2 s = 0
const FULL_EMBEDDING_MS = 10
const ZERO_EMBEDDING_MS = 2000

const clamp = (n) => Math.min(100, Math.max(0, n))

function speedPoints(perSec, fullPerSec) {
  if (!Number.isFinite(perSec)) return null
  if (perSec <= 1) return 0
  return clamp((100 * Math.log(perSec)) / Math.log(fullPerSec))
}

function timePoints(ms, fullMs, zeroMs) {
  if (!Number.isFinite(ms) || ms <= 0) return null
  return clamp((100 * Math.log(zeroMs / ms)) / Math.log(zeroMs / fullMs))
}

// null when stopped or nothing was measured
export function benchmarkScore(result) {
  if (!result || result.stopped || result.error) return null
  const parts = [
    speedPoints(result.generation?.predictedPerSec, FULL_GENERATION_PER_SEC),
    speedPoints(result.generation?.promptPerSec, FULL_PROMPT_PER_SEC),
    speedPoints(result.translation?.predictedPerSec, FULL_GENERATION_PER_SEC),
    timePoints(result.decision?.msPerItem, FULL_DECISION_MS, ZERO_DECISION_MS),
    timePoints(result.embedding?.msPerItem, FULL_EMBEDDING_MS, ZERO_EMBEDDING_MS),
  ].filter((p) => p !== null)
  if (parts.length === 0) return null
  return Math.round(parts.reduce((sum, p) => sum + p, 0) / parts.length)
}

// The tier says how it will feel in the app
export function benchmarkTier(score) {
  if (score === null || score === undefined) return { tier: 'unknown', label: '—' }
  if (score >= 70) return { tier: 'snappy', label: '✓ Snappy' }
  if (score >= 45) return { tier: 'good', label: '✓ Practical' }
  if (score >= 25) return { tier: 'slow', label: '△ Slow' }
  return { tier: 'poor', label: '✗ Too slow' }
}

const sec = (ms) => `${(ms / 1000).toFixed(1)} s`
const num = (n) => (Number.isFinite(n) ? n.toFixed(1) : '—')

export function resultLines(r) {
  const lines = []
  if (Number.isFinite(r.loadMs)) lines.push(`Load ${sec(r.loadMs)}`)
  if (r.generation) {
    const g = r.generation
    lines.push(
      `Summary ${sec(g.totalMs)}: first word ${sec(g.ttftMs)}, reading ${num(g.promptPerSec)} tok/s, writing ${num(g.predictedPerSec)} tok/s`,
    )
  }
  if (r.translation) {
    lines.push(`Translation ${sec(r.translation.totalMs)}: writing ${num(r.translation.predictedPerSec)} tok/s`)
  }
  if (r.decision) {
    lines.push(`Article checks: ${Math.round(r.decision.msPerItem)} ms each, ${r.decision.correct}/${r.decision.total} correct`)
  }
  if (r.embedding) {
    lines.push(`For you: ${Math.round(r.embedding.msPerItem)} ms per article`)
  }
  if (r.stopped) lines.push('Stopped before the end')
  if (r.error) lines.push(`Failed: ${r.error}`)
  return lines
}

export function benchmarkReportText(deviceLine, rows) {
  return [
    `FeedOwn Benchmark (${deviceLine})`,
    ...rows.flatMap((r) => [
      '',
      r.score === null ? r.name : `${r.name}: ${r.score} (${benchmarkTier(r.score).label})`,
      ...r.lines,
    ]),
  ].join('\n')
}
