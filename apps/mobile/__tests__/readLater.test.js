jest.mock('@react-native-async-storage/async-storage', () => ({}))

import {
  addItem,
  daysLeft,
  daysLeftLabel,
  dropExpired,
  expiryOf,
  removeItem,
  snapshotOf,
} from '../src/utils/readLater'

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-04T12:00:00Z')
const article = (id, extra = {}) => ({ id, title: `t${id}`, description: 'd', ...extra })

describe('readLater', () => {
  it('keeps only the fields the Later tab shows, with a short description', () => {
    const s = snapshotOf({ ...article('a'), description: 'x'.repeat(900), content: 'big', foo: 1 })
    expect(Object.keys(s).sort()).toEqual(['description', 'id', 'title'])
    expect(s.description).toHaveLength(500)
  })

  it('adds newest first and moves an article added again to the top', () => {
    let items = addItem([], article('a'), NOW)
    items = addItem(items, article('b'), NOW + 1)
    items = addItem(items, article('a'), NOW + 2)
    expect(items.map((i) => i.article.id)).toEqual(['a', 'b'])
    expect(removeItem(items, 'a').map((i) => i.article.id)).toEqual(['b'])
  })

  it('expires with the article, or 7 days after it was fetched', () => {
    const withExpiry = { article: article('a', { expiresAt: new Date(NOW + 2.5 * DAY).toISOString() }), savedAt: '' }
    expect(daysLeft(withExpiry, NOW)).toBe(2)
    expect(daysLeftLabel(withExpiry, NOW)).toBe('2 days left')
    const fetched = { article: article('b', { fetchedAt: new Date(NOW - 6.5 * DAY).toISOString() }), savedAt: '' }
    expect(expiryOf(fetched)).toBe(NOW + 0.5 * DAY)
    expect(daysLeftLabel(fetched, NOW)).toBe('Expires today')
  })

  it('drops expired entries', () => {
    const gone = { article: article('a', { expiresAt: new Date(NOW - 1).toISOString() }), savedAt: '' }
    const kept = { article: article('b', { expiresAt: new Date(NOW + DAY).toISOString() }), savedAt: '' }
    expect(dropExpired([gone, kept], NOW)).toEqual([kept])
  })
})
