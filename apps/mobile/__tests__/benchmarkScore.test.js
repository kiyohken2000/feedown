import { benchmarkScore, benchmarkTier, resultLines, benchmarkReportText } from '../src/ai/benchmarkScore'

describe('benchmarkScore', () => {
  it('gives full marks at the reference speeds', () => {
    expect(benchmarkScore({ generation: { predictedPerSec: 128, promptPerSec: 2048 } })).toBe(100)
    expect(benchmarkScore({ decision: { msPerItem: 100 } })).toBe(100)
    expect(benchmarkScore({ embedding: { msPerItem: 10 } })).toBe(100)
  })

  it('scores on a log scale and clamps', () => {
    // sqrt of the reference speed = half the points
    expect(benchmarkScore({ translation: { predictedPerSec: Math.sqrt(128) } })).toBe(50)
    expect(benchmarkScore({ decision: { msPerItem: 1000 } })).toBe(50)
    expect(benchmarkScore({ decision: { msPerItem: 60000 } })).toBe(0)
    expect(benchmarkScore({ generation: { predictedPerSec: 0.5 } })).toBe(0)
  })

  it('averages the parts that were measured', () => {
    expect(benchmarkScore({ generation: { predictedPerSec: 128, promptPerSec: null } })).toBe(100)
    expect(benchmarkScore({ generation: { predictedPerSec: 128, promptPerSec: 1 } })).toBe(50)
  })

  it('has no score when stopped, failed or empty', () => {
    expect(benchmarkScore({ stopped: true, generation: { predictedPerSec: 50 } })).toBeNull()
    expect(benchmarkScore({ error: 'x' })).toBeNull()
    expect(benchmarkScore({})).toBeNull()
  })
})

describe('benchmarkTier', () => {
  it('maps the score to how it feels', () => {
    expect(benchmarkTier(80).tier).toBe('snappy')
    expect(benchmarkTier(50).tier).toBe('good')
    expect(benchmarkTier(30).tier).toBe('slow')
    expect(benchmarkTier(10).tier).toBe('poor')
    expect(benchmarkTier(null).tier).toBe('unknown')
  })
})

describe('report', () => {
  it('lists what was measured', () => {
    const lines = resultLines({
      loadMs: 1500,
      generation: { totalMs: 4000, ttftMs: 1000, promptPerSec: 300, predictedPerSec: 20 },
      decision: { msPerItem: 512.4, correct: 19, total: 20 },
    })
    expect(lines[0]).toBe('Load 1.5 s')
    expect(lines[1]).toMatch(/first word 1\.0 s.*reading 300\.0 tok\/s.*writing 20\.0 tok\/s/)
    expect(lines[2]).toBe('Article checks: 512 ms each, 19/20 correct')
  })

  it('puts the device and every model in the copied text', () => {
    const text = benchmarkReportText('iPhone / iOS 27 / RAM 3.6 GB', [
      { name: 'A', score: 72, lines: ['x'] },
      { name: 'B', score: null, lines: [] },
    ])
    expect(text).toMatch(/^FeedOwn Benchmark \(iPhone/)
    expect(text).toMatch(/A: 72 \(✓ Snappy\)/)
    expect(text).toMatch(/\nB\n|\nB$/)
  })
})
