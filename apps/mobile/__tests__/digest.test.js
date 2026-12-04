import {
  DIGEST_CRITERIA,
  DIGEST_TOPICS,
  digestKey,
  groupDigest,
  recentArticles,
  topicSummaryMessages,
} from '../src/ai/decision/digest'

const a = (id, publishedAt, extra = {}) => ({ id, title: `t${id}`, description: `<p>d${id}</p>`, publishedAt, ...extra })

describe('digest', () => {
  it('offers the highlight topics plus general news, and "other"', () => {
    const keys = DIGEST_TOPICS.map((t) => t.key)
    expect(keys).toEqual(expect.arrayContaining(['ai', 'games', 'sports', 'weather', 'life', 'culture']))
    expect(new Set(keys).size).toBe(keys.length)
    expect(DIGEST_CRITERIA.other).toBeDefined()
    expect(DIGEST_CRITERIA.ai).toMatch(/人工知能/)
  })

  it('takes the newest articles', () => {
    const list = [a('1', '2026-12-01'), a('2', '2026-12-03'), a('3', '2026-12-02')]
    expect(recentArticles(list, 2).map((x) => x.id)).toEqual(['2', '3'])
  })

  it('groups by topic, biggest first, other apart', () => {
    const list = [a('1'), a('2'), a('3'), a('4'), a('5')]
    const { topics, other } = groupDigest(list, { 1: 'ai', 2: 'games', 3: 'ai', 4: 'other' })
    expect(topics.map((t) => [t.key, t.articles.map((x) => x.id)])).toEqual([['ai', ['1', '3']], ['games', ['2']]])
    expect(other.map((x) => x.id)).toEqual(['4'])
  })

  it('summarizes one topic in the output language, from its articles only', () => {
    const topic = { key: 'ai', label: 'AI', description: '人工知能', articles: [a('1')] }
    const [ja] = topicSummaryMessages(topic, 'ja')
    expect(ja.content).toMatch(/「人工知能」に関する今日のニュース/)
    expect(ja.content).toMatch(/- t1 — d1/)
    expect(topicSummaryMessages(topic, 'en')[0].content).toMatch(/in English/)
  })

  it('keys the digest by articles, model and language', () => {
    const list = [a('2'), a('1')]
    expect(digestKey(list, 'm', 'ja')).toBe(digestKey([a('1'), a('2')], 'm', 'ja'))
    expect(digestKey(list, 'm', 'ja')).not.toBe(digestKey(list, 'm', 'en'))
  })
})

describe('digest: which topics get a summary', () => {
  const { shouldSummarize } = require('../src/ai/decision/digest')
  it('summarizes topics with two or more articles only', () => {
    expect(shouldSummarize({ articles: [{}] })).toBe(false)
    expect(shouldSummarize({ articles: [{}, {}] })).toBe(true)
  })
})
