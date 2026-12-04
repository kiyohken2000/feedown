import {
  normalize,
  scoreArticles,
  evaluateRanking,
  findHubs,
  runEmbeddingVariants,
} from '../src/ai/llama/embedBench'

const articles = [
  { id: 'a', related: true },
  { id: 'b', related: false },
  { id: 'c', related: true },
  { id: 'd', related: false },
]

describe('embedBench', () => {
  it('normalizes to unit length and leaves a zero vector alone', () => {
    const v = normalize([3, 4])
    expect(v[0]).toBeCloseTo(0.6)
    expect(v[1]).toBeCloseTo(0.8)
    expect(normalize([0, 0])).toEqual([0, 0])
  })

  it('ranks articles near the favorites first', () => {
    const favs = [[1, 0, 0], [0.9, 0.1, 0]]
    const news = [[1, 0, 0], [0, 1, 0], [0.8, 0.2, 0], [0, 0, 1]]
    const scores = scoreArticles(favs, news)
    const r = evaluateRanking(articles, scores, 2)
    expect(r.top.map((t) => t.id)).toEqual(['a', 'c'])
    expect(r.hits).toBe(2)
    expect(r.precision).toBe(1)
    expect(r.recall).toBe(1)
    expect(r.relatedRanks).toEqual([1, 2])
  })

  it('max mode follows the closest single favorite', () => {
    const favs = [[1, 0, 0], [0, 0, 1]]
    const news = [[0.9, 0.1, 0], [0, 1, 0], [0, 0.1, 0.9], [0.5, 0.5, 0]]
    const scores = scoreArticles(favs, news, { mode: 'max' })
    expect(scores[0]).toBeGreaterThan(scores[1])
    expect(scores[2]).toBeGreaterThan(scores[1])
  })

  it('finds an article that is in every favorite\'s top-k', () => {
    const favs = [[1, 0.2, 0], [0, 0.2, 1]]
    // 'b' sits between both favorites: a hub
    const news = [[1, 0, 0], [0.6, 0.3, 0.6], [0, 0, 1], [0, 1, 0]]
    const hubs = findHubs(articles, favs, news, 2)
    expect(hubs.map((h) => h.id)).toEqual(['b'])
    expect(hubs[0]).toMatchObject({ count: 2, of: 2 })
  })

  it('runs the four variants', () => {
    const favs = [[1, 0, 0], [0.9, 0.1, 0]]
    const news = [[1, 0, 0], [0, 1, 0], [0.8, 0.2, 0], [0, 0, 1]]
    const out = runEmbeddingVariants(articles, favs, news, 2)
    expect(out.map((v) => v.key)).toEqual(['centroid', 'centroid-centered', 'max', 'max-centered'])
    for (const v of out) expect(v.k).toBe(2)
  })
})
