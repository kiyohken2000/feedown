// Ranking math for the embedding check (docs/llama-rn-post-merge-plan.md phase G, step 7):
// rank today's new articles by closeness to the favorites and see how many
// of the expected ones land at the top. Pure functions, no model calls.

export function normalize(v) {
  let sum = 0
  for (const x of v) sum += x * x
  const len = Math.sqrt(sum)
  return len > 0 ? v.map((x) => x / len) : v.slice()
}

export function dot(a, b) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i] * b[i]
  return s
}

export function meanVector(vectors) {
  const out = new Array(vectors[0].length).fill(0)
  for (const v of vectors) for (let i = 0; i < v.length; i++) out[i] += v[i]
  return out.map((x) => x / vectors.length)
}

// Subtracting the mean of the day's articles removes the direction they all
// share, a common fix for hubness (one text near every query).
function center(vectors, mean) {
  if (!mean) return vectors.map(normalize)
  return vectors.map((v) => normalize(v.map((x, i) => x - mean[i])))
}

// mode 'centroid': similarity to the favorites' mean vector.
// mode 'max': similarity to the closest single favorite.
export function scoreArticles(favoriteVecs, newVecs, { mode = 'centroid', centerOn = null } = {}) {
  const favs = center(favoriteVecs, centerOn)
  const news = center(newVecs, centerOn)
  if (mode === 'max') {
    return news.map((n) => Math.max(...favs.map((f) => dot(n, f))))
  }
  const c = normalize(meanVector(favs))
  return news.map((n) => dot(n, c))
}

// articles: [{ id, related }], scores aligned with it.
export function evaluateRanking(articles, scores, k) {
  const ranked = articles
    .map((a, i) => ({ id: a.id, related: !!a.related, score: scores[i] }))
    .sort((a, b) => b.score - a.score)
  const top = ranked.slice(0, k)
  const relatedTotal = articles.filter((a) => a.related).length
  const hits = top.filter((r) => r.related).length
  // Rank (1-based) of every related article, to see how far down the misses are
  const relatedRanks = ranked
    .map((r, i) => (r.related ? i + 1 : null))
    .filter((x) => x !== null)
  return {
    k,
    hits,
    relatedTotal,
    precision: k > 0 ? hits / k : 0,
    recall: relatedTotal > 0 ? hits / relatedTotal : 0,
    top: top.map((r) => ({ id: r.id, related: r.related, score: r.score })),
    relatedRanks,
    min: ranked[ranked.length - 1]?.score ?? NaN,
    max: ranked[0]?.score ?? NaN,
  }
}

// Hubness: for each favorite on its own, take the top-k new articles, and
// count how often each article shows up. An article in the top-k of most
// favorites is a hub.
export function findHubs(articles, favoriteVecs, newVecs, k, { centerOn = null, minShare = 0.7 } = {}) {
  const favs = center(favoriteVecs, centerOn)
  const news = center(newVecs, centerOn)
  const counts = new Map()
  for (const f of favs) {
    const top = news
      .map((n, i) => ({ i, s: dot(n, f) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
    for (const { i } of top) counts.set(i, (counts.get(i) ?? 0) + 1)
  }
  return [...counts.entries()]
    .filter(([, c]) => c / favs.length >= minShare)
    .sort((a, b) => b[1] - a[1])
    .map(([i, c]) => ({ id: articles[i].id, related: !!articles[i].related, count: c, of: favs.length }))
}

// The four variants the handoff asks for: centroid / max, with and without
// subtracting the day's mean vector.
export function runEmbeddingVariants(articles, favoriteVecs, newVecs, k) {
  const dayMean = meanVector(newVecs.map(normalize))
  const variants = [
    { key: 'centroid', mode: 'centroid', centerOn: null },
    { key: 'centroid-centered', mode: 'centroid', centerOn: dayMean },
    { key: 'max', mode: 'max', centerOn: null },
    { key: 'max-centered', mode: 'max', centerOn: dayMean },
  ]
  return variants.map((v) => ({
    key: v.key,
    ...evaluateRanking(articles, scoreArticles(favoriteVecs, newVecs, v), k),
    hubs: findHubs(articles, favoriteVecs, newVecs, k, { centerOn: v.centerOn }),
  }))
}
