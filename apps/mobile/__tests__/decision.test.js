import {
  HIGHLIGHT_TOPICS,
  MAX_HIGHLIGHT_TOPICS,
  activeTopicKeys,
  matchedTopicLabels,
  topicQuestions,
  topicScores,
  topicStateOf,
} from '../src/ai/decision/topics'
import {
  guardContextParams,
  guardQuestion,
  guardRefusal,
  shouldRefuse,
} from '../src/ai/decision/chatGuard'

describe('topics', () => {
  it('has unique keys', () => {
    const keys = HIGHLIGHT_TOPICS.map((t) => t.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('drops unknown keys and caps the selection', () => {
    expect(activeTopicKeys(['ai', 'gone', 'games', 'food', 'space'])).toEqual(['ai', 'games', 'food'])
    expect(MAX_HIGHLIGHT_TOPICS).toBe(3)
    expect(activeTopicKeys(undefined)).toEqual([])
  })

  it('asks one noul question per topic', () => {
    const q = topicQuestions(['ai', 'games'])
    expect(Object.keys(q)).toEqual(['ai', 'games'])
    expect(q.ai.type).toBe('noul')
    expect(q.ai.instructions).toMatch(/人工知能/)
  })

  it('reads the probabilities and labels the matches', () => {
    const scores = topicScores({ ai: { noul: 0.9 }, games: { noul: 0.2 }, food: {} }, ['ai', 'games', 'food'])
    expect(scores).toEqual({ ai: 0.9, games: 0.2 })
    expect(matchedTopicLabels(scores, ['ai', 'games'])).toEqual(['AI'])
    expect(matchedTopicLabels({ ai: 0.59 }, ['ai'])).toEqual([])
    expect(matchedTopicLabels(undefined, ['ai'])).toEqual([])
  })

  it('builds the state from the title and plain-text description', () => {
    expect(topicStateOf({ title: 'T', description: '<p>a <b>b</b></p>' })).toBe('T\na b')
    expect(topicStateOf({ title: 'T' })).toBe('T')
  })
})

describe('chat guard', () => {
  it('refuses only when the answer is clearly missing', () => {
    expect(shouldRefuse(0.1)).toBe(true)
    expect(shouldRefuse(0.5)).toBe(false)
    // Unknown never blocks the chat
    expect(shouldRefuse(undefined)).toBe(false)
    expect(shouldRefuse(NaN)).toBe(false)
  })

  it('carries the previous question for follow-ups', () => {
    expect(guardQuestion('いつ？')).not.toMatch(/直前/)
    expect(guardQuestion('いつ？', '新型EVの名前は？')).toMatch(/直前の質問: 新型EVの名前は？/)
  })

  it('answers in the output language, English otherwise', () => {
    expect(guardRefusal('ja')).toMatch(/書かれていない/)
    expect(guardRefusal('fr')).toBe(guardRefusal('en'))
  })

  it('sizes the batch to the article', () => {
    expect(guardContextParams('a'.repeat(100))).toEqual({ n_ctx: 2048, n_batch: 2048, n_ubatch: 2048 })
    expect(guardContextParams('a'.repeat(4000)).n_batch).toBe(5120)
    expect(guardContextParams('a'.repeat(20000)).n_batch).toBe(8192)
  })
})

import {
  parseTopicSuggestions,
  suggestedTopic,
  buildTopicSuggestionMessages,
  topicByKey,
} from '../src/ai/decision/topics'

describe('suggested topics', () => {
  it('parses one topic per line, dropping numbering, bullets, quotes and preamble', () => {
    const text = '以下がよく出てくる話題です：\n1. スマートフォン\n- 「生成AI」\n・ゲーム\n2) iPhone\nスマートフォン\n'
    expect(parseTopicSuggestions(text)).toEqual(['スマートフォン', '生成AI', 'ゲーム', 'iPhone'])
  })

  it('accepts a comma-separated reply and caps at 8', () => {
    expect(parseTopicSuggestions('a, b, c, d, e, f, g, h, i, j')).toHaveLength(8)
    expect(parseTopicSuggestions('AI、セキュリティ')).toEqual(['AI', 'セキュリティ'])
  })

  it('drops labels that are too long to be a topic name', () => {
    expect(parseTopicSuggestions('これはとても長い説明文で話題の名前ではありませんよね本当に')).toEqual([])
  })

  it('keeps the same key for the same label', () => {
    expect(suggestedTopic('ゲーム').key).toBe(suggestedTopic('ゲーム').key)
    expect(suggestedTopic('ゲーム').key).not.toBe(suggestedTopic('映画').key)
    expect(suggestedTopic('ゲーム').question).toBe('この記事は「ゲーム」の話題ですか？')
  })

  it('looks up suggested topics next to the fixed ones', () => {
    const s = [{ key: suggestedTopic('円安').key, label: '円安' }]
    expect(topicByKey(s[0].key, s).label).toBe('円安')
    expect(topicByKey('ai', s).label).toBe('AI')
    expect(topicByKey(s[0].key)).toBeNull()
  })

  it('asks in the output language', () => {
    expect(buildTopicSuggestionMessages(['t'], 'ja')[0].content).toMatch(/最大8個/)
    expect(buildTopicSuggestionMessages(['t'], 'en')[0].content).toMatch(/at most 8/)
  })
})
