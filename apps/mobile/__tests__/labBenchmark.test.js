jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
jest.mock('../src/contexts/AiContext', () => ({ useAi: jest.fn() }))
jest.mock('react-native-executorch', () => ({ models: { llm: new Proxy({}, { get: () => ({}) }) } }))
jest.mock('expo-device', () => ({}))
jest.mock('llama.rn', () => ({}))
jest.mock('expo-file-system/legacy', () => ({}))
jest.mock('@react-native-async-storage/async-storage', () => ({}))

import {
  ALL_BENCHMARK_MODELS,
  mergeGenerationResult,
  promptsByTest,
  promptsForTests,
} from '../src/ai/lab/labBenchmark'

describe('lab benchmark rows', () => {
  it('lists each model once', () => {
    const ids = ALL_BENCHMARK_MODELS.map((m) => m.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some((id) => id.includes('#digest'))).toBe(false)
  })

  it('builds the prompt list from the picked tests', () => {
    expect(promptsForTests(['summary']).every((p) => p.test === 'summary')).toBe(true)
    const both = promptsForTests(['summary', 'digest'])
    expect(new Set(both.map((p) => p.test))).toEqual(new Set(['summary', 'digest']))
  })

  it('keeps the results of tests that were not run', () => {
    const prev = { modelId: 'm', prompts: [{ promptId: 'a', test: 'summary' }, { promptId: 'd', test: 'digest' }] }
    const next = { modelId: 'm', prompts: [{ promptId: 'd', test: 'digest', output: 'new' }] }
    const merged = mergeGenerationResult(prev, next, ['digest'])
    expect(merged.prompts.map((p) => `${p.test}:${p.promptId}`)).toEqual(['summary:a', 'digest:d'])
    expect(merged.prompts[1].output).toBe('new')
    // Old results without a test field count as summary
    expect(promptsByTest({ prompts: [{ promptId: 'x' }] }).summary).toHaveLength(1)
  })
})
