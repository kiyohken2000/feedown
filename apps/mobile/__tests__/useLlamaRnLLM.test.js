jest.mock('llama.rn', () => ({ initLlama: jest.fn() }))
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/' }))

import { toCompletionParams } from '../src/ai/llama/useLlamaRnLLM'

describe('toCompletionParams', () => {
  it('maps executorch generationConfig names to llama.rn params', () => {
    expect(
      toCompletionParams({ temperature: 0.3, topP: 0.6, minP: 0.1, repetitionPenalty: 1.05 }),
    ).toEqual({
      temperature: 0.3,
      top_p: 0.6,
      min_p: 0.1,
      penalty_repeat: 1.05,
      enable_thinking: false,
      n_predict: 2048,
    })
  })

  it('falls back to the model sampling for fields the caller leaves out', () => {
    const p = toCompletionParams({ temperature: 0.7 }, { temperature: 0.1, top_k: 50, penalty_repeat: 1.1 })
    expect(p).toMatchObject({ temperature: 0.7, top_k: 50, penalty_repeat: 1.1 })
  })

  it('passes thinking and the token cap through', () => {
    expect(toCompletionParams({ enableThinking: true, maxNewTokens: 100 })).toMatchObject({
      enable_thinking: true,
      n_predict: 100,
    })
  })
})
