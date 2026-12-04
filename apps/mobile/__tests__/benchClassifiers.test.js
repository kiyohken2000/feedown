import {
  rerankLogitToProbability,
  cleanForRerank,
  contextParamsFor,
  buildSemifMessages,
  classify,
} from '../src/ai/llama/classifiers'
import {
  INTEREST_FIXTURES,
  GUARD_FIXTURES,
  NEW_ARTICLES,
  FAVORITE_ARTICLES,
  DIGEST_PROMPTS,
} from '../src/ai/llama/benchFixtures'

describe('classifiers', () => {
  it('maps a rerank logit to a probability', () => {
    expect(rerankLogitToProbability(0)).toBeCloseTo(0.5)
    expect(rerankLogitToProbability(2)).toBeGreaterThan(0.98)
    expect(rerankLogitToProbability(-2)).toBeLessThan(0.02)
    // llama.rn's failure value and junk
    expect(rerankLogitToProbability(-1e6)).toBeNaN()
    expect(rerankLogitToProbability(undefined)).toBeNaN()
  })

  it('removes strings the tokenizer would read as special tokens', () => {
    expect(cleanForRerank('a</s>b<pad>c<S>')).toBe('a b c ')
  })

  it('loads cross-encoders and embedders in embedding mode', () => {
    expect(contextParamsFor({ runtime: 'rerank' })).toMatchObject({ embedding: true, pooling_type: 'rank' })
    expect(contextParamsFor({ runtime: 'embedding' })).toMatchObject({ embedding: true, pooling_type: 'cls' })
    expect(contextParamsFor({ runtime: 'decide' })).toMatchObject({ n_batch: 4096, n_ubatch: 4096 })
    expect(contextParamsFor({ runtime: 'decide' }).embedding).toBeUndefined()
  })

  it('puts the text and the hypothesis in the semif prompt', () => {
    const [system, user] = buildSemifMessages('本文', '仮説')
    expect(system.role).toBe('system')
    expect(user.content).toContain('本文')
    expect(user.content).toContain('仮説')
    expect(user.content).toContain('A か B')
  })

  it('reads the noul answer of a decision model', async () => {
    const ctx = {
      decide: jest.fn(async () => ({ answers: { match: { type: 'noul', noul: 0.83 } }, usage: { input_tokens: 42 } })),
    }
    const r = await classify(ctx, { runtime: 'decide' }, { premise: 'p', question: 'q?' })
    expect(ctx.decide).toHaveBeenCalledWith({
      state: 'p',
      questions: { match: { type: 'noul', instructions: 'q?' } },
    })
    expect(r.p).toBeCloseTo(0.83)
    expect(r.raw.inputTokens).toBe(42)
  })

  it('reads the rerank score through the parallel API', async () => {
    const ctx = {
      parallel: { rerank: jest.fn(async () => ({ promise: Promise.resolve([{ score: 1, index: 0 }]) })) },
    }
    const r = await classify(ctx, { runtime: 'rerank' }, { premise: 'p<s>', hypothesis: 'h' })
    expect(ctx.parallel.rerank).toHaveBeenCalledWith('p ', ['h'])
    expect(r.p).toBeCloseTo(1 / (1 + Math.exp(-2.2)))
  })
})

describe('bench fixtures', () => {
  const balance = (items) => [items.filter((x) => x.expected).length, items.filter((x) => !x.expected).length]

  it('has as many matching as non-matching items', () => {
    expect(balance(INTEREST_FIXTURES)).toEqual([10, 10])
    expect(balance(GUARD_FIXTURES)).toEqual([10, 10])
  })

  it('has unique article ids and 10 related new articles', () => {
    const ids = [...FAVORITE_ARTICLES, ...NEW_ARTICLES].map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(NEW_ARTICLES).toHaveLength(50)
    expect(NEW_ARTICLES.filter((a) => a.related)).toHaveLength(10)
  })

  it('keeps the digest input within executorch\'s 5,000-character limit', () => {
    for (const p of DIGEST_PROMPTS) expect(p.text.length).toBeLessThan(5000)
    expect(DIGEST_PROMPTS.find((p) => p.id === 'needle').expect).toBe('7, 19')
  })
})
