// #28 Read later: articles the user marked read but wants to come back to.
// Stored on the device only (docs/BRUSHUP_PLAN.md #28), per user. Each entry
// keeps a snapshot of the article so the Later tab works without the article
// being loaded in Home. Entries expire with the article (7 days on the
// server, functions/api/refresh.ts) and are dropped when shown.

import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = '@feedown_read_later_v1'
const DAY_MS = 24 * 60 * 60 * 1000
// Fallback when the article carries no expiresAt (same lifetime as the server)
const ARTICLE_LIFETIME_MS = 7 * DAY_MS

const SNAPSHOT_FIELDS = [
  'id',
  'title',
  'url',
  'description',
  'feedId',
  'feedTitle',
  'imageUrl',
  'publishedAt',
  'fetchedAt',
  'expiresAt',
]

export function snapshotOf(article) {
  const out = {}
  for (const f of SNAPSHOT_FIELDS) {
    if (article[f] !== undefined) out[f] = article[f]
  }
  // Keep the stored list small: the card shows two lines of description
  if (typeof out.description === 'string') out.description = out.description.slice(0, 500)
  return out
}

export function expiryOf(item) {
  const a = item.article
  if (a.expiresAt) return new Date(a.expiresAt).getTime()
  const base = a.fetchedAt ?? a.publishedAt ?? item.savedAt
  return new Date(base).getTime() + ARTICLE_LIFETIME_MS
}

// Whole days left, at least 0 ("expires today")
export function daysLeft(item, now = Date.now()) {
  return Math.max(0, Math.floor((expiryOf(item) - now) / DAY_MS))
}

export function daysLeftLabel(item, now = Date.now()) {
  const d = daysLeft(item, now)
  if (d === 0) return 'Expires today'
  return d === 1 ? '1 day left' : `${d} days left`
}

export function dropExpired(items, now = Date.now()) {
  return items.filter((it) => expiryOf(it) > now)
}

// Newest first; adding again moves the article to the top
export function addItem(items, article, now = Date.now()) {
  return [
    { article: snapshotOf(article), savedAt: new Date(now).toISOString() },
    ...items.filter((it) => it.article.id !== article.id),
  ]
}

export function removeItem(items, articleId) {
  return items.filter((it) => it.article.id !== articleId)
}

export async function loadReadLater(userId) {
  if (!userId) return []
  try {
    const raw = await AsyncStorage.getItem(KEY)
    const data = raw ? JSON.parse(raw) : null
    if (data?.userId !== userId || !Array.isArray(data.items)) return []
    return data.items
  } catch {
    return []
  }
}

export async function saveReadLater(userId, items) {
  if (!userId) return
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ userId, items }))
  } catch (e) {
    console.warn('[readLater] save failed:', e?.message ?? e)
  }
}

export async function clearReadLater() {
  try {
    await AsyncStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
