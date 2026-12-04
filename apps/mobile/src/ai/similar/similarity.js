// "Similar to your favorites": pure helpers (no model, no storage).
//
// Each article is embedded once (bge-m3, 1024 dims). The favorites' mean
// vector stands for the user's taste; loaded articles are ranked by cosine
// similarity to it. bge-m3 similarities sit in a narrow band (0.4-0.7 in the
// 2026-12-04 bench, docs/llama-rn-post-merge-plan.md phase G), so a fixed
// cutoff does not work: an article is marked only when it ranks near the top
// of today's list AND stands out from the rest of it.

import { normalize, meanVector, dot } from '../llama/embedBench'

export const SIMILAR_MIN_FAVORITES = 3
const MAX_SHARE = 0.1 // top 10% of the candidates
const MAX_MARKS = 5
const MIN_Z = 1.0 // standard deviations above the list's mean
const MIN_CANDIDATES = 10
const MAX_DESCRIPTION_CHARS = 300

function stripHtml(text) {
  return (text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
}

// What gets embedded: the title and the start of the description
export function embedTextOf({ title, description }) {
  const desc = stripHtml(description).slice(0, MAX_DESCRIPTION_CHARS)
  return desc ? `${stripHtml(title)}\n${desc}` : stripHtml(title)
}

// A vector's direction stored as int8 in base64: 1024 dims → ~1.4 KB. The
// largest component maps to ±127 (only the direction matters: it is
// normalized again on decode), so cosine similarity barely moves.
export function encodeVector(vec) {
  const maxAbs = vec.reduce((m, x) => Math.max(m, Math.abs(x)), 0) || 1
  let bin = ''
  for (const x of vec) {
    const q = Math.max(-127, Math.min(127, Math.round((x / maxAbs) * 127)))
    bin += String.fromCharCode(q & 0xff)
  }
  return btoa(bin)
}

export function decodeVector(str) {
  const bin = atob(str)
  const out = new Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i)
    out[i] = (b > 127 ? b - 256 : b) / 127
  }
  return normalize(out)
}

// favoriteVecs: arrays; candidates: [{ id, vec }]
// Returns Map id → score for the articles to mark (may be empty).
export function pickSimilar(favoriteVecs, candidates) {
  const marks = new Map()
  if (favoriteVecs.length < SIMILAR_MIN_FAVORITES) return marks
  if (candidates.length < MIN_CANDIDATES) return marks

  const taste = normalize(meanVector(favoriteVecs.map(normalize)))
  const scored = candidates.map((c) => ({ id: c.id, score: dot(normalize(c.vec), taste) }))
  const mean = scored.reduce((s, c) => s + c.score, 0) / scored.length
  const sd = Math.sqrt(scored.reduce((s, c) => s + (c.score - mean) ** 2, 0) / scored.length)
  if (!(sd > 0)) return marks

  const limit = Math.min(MAX_MARKS, Math.max(1, Math.round(scored.length * MAX_SHARE)))
  scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .filter((c) => (c.score - mean) / sd >= MIN_Z)
    .forEach((c) => marks.set(c.id, c.score))
  return marks
}
