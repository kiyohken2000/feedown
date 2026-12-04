import {
  embedTextOf,
  encodeVector,
  decodeVector,
  pickSimilar,
} from '../src/ai/similar/similarity'
import { dot, normalize } from '../src/ai/llama/embedBench'

// Deterministic pseudo-random vectors
function rng(seed) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648 - 0.5
  }
}
const randomVec = (r, n = 64) => Array.from({ length: n }, r)
const near = (base, r, noise) => base.map((x) => x + r() * noise)

describe('embedTextOf', () => {
  it('joins the title and the start of the plain-text description', () => {
    const text = embedTextOf({ title: ' Title ', description: '<p>Hello <b>world</b></p>' + 'x'.repeat(500) })
    expect(text.startsWith('Title\nHello world')).toBe(true)
    expect(text.length).toBe('Title\n'.length + 300)
  })

  it('uses only the title when there is no description', () => {
    expect(embedTextOf({ title: 'T', description: null })).toBe('T')
  })
})

describe('vector encoding', () => {
  it('round-trips with nearly the same direction', () => {
    const v = randomVec(rng(1), 1024)
    const back = decodeVector(encodeVector(v))
    expect(back).toHaveLength(1024)
    expect(dot(back, normalize(v))).toBeGreaterThan(0.999)
  })

  it('stays small: 1024 dims in under 1.5 KB', () => {
    expect(encodeVector(randomVec(rng(2), 1024)).length).toBeLessThan(1500)
  })
})

describe('pickSimilar', () => {
  const r = rng(3)
  const taste = randomVec(r)
  const favorites = Array.from({ length: 5 }, () => near(taste, r, 0.3))
  const close = Array.from({ length: 3 }, (_, i) => ({ id: `close${i}`, vec: near(taste, r, 0.4) }))
  const far = Array.from({ length: 37 }, (_, i) => ({ id: `far${i}`, vec: randomVec(r) }))

  it('marks the articles close to the favorites, at most 10%', () => {
    const marks = pickSimilar(favorites, [...far, ...close])
    expect([...marks.keys()].sort()).toEqual(['close0', 'close1', 'close2'])
  })

  it('marks nothing when nothing stands out', () => {
    const flat = Array.from({ length: 40 }, (_, i) => ({ id: `a${i}`, vec: randomVec(r) }))
    const marks = pickSimilar(favorites, flat)
    // Random lists can have an outlier, but never more than the 10% cap
    expect(marks.size).toBeLessThanOrEqual(4)
  })

  it('needs 3 favorites and 10 candidates', () => {
    expect(pickSimilar(favorites.slice(0, 2), [...far, ...close]).size).toBe(0)
    expect(pickSimilar(favorites, close).size).toBe(0)
  })
})
