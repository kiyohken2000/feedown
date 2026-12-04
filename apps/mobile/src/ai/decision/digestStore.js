// #29 caches: each article's digest topic (so only new articles are sorted)
// and the last generated digest (shown again until the articles change).

import AsyncStorage from '@react-native-async-storage/async-storage'

const TOPICS_KEY = '@feedown_digest_topics_v1'
const DIGEST_KEY = '@feedown_digest_v1'
const MAX_ASSIGNMENTS = 500

async function readJson(key) {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

async function writeJson(key, value) {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value))
  } catch (e) {
    console.warn('[digest] save failed:', e?.message ?? e)
  }
}

// { [articleId]: topicKey } for the given decision model
export async function loadDigestTopics(modelId) {
  const data = await readJson(TOPICS_KEY)
  return data?.modelId === modelId ? data.assignments ?? {} : {}
}

export async function saveDigestTopics(modelId, assignments) {
  const entries = Object.entries(assignments)
  const trimmed = entries.slice(Math.max(0, entries.length - MAX_ASSIGNMENTS))
  await writeJson(TOPICS_KEY, { modelId, assignments: Object.fromEntries(trimmed) })
}

// { key, generatedAt, summaries: { [topicKey]: text } }
export async function loadLastDigest() {
  return readJson(DIGEST_KEY)
}

export async function saveLastDigest(digest) {
  await writeJson(DIGEST_KEY, digest)
}

export async function clearDigestCaches() {
  try {
    await AsyncStorage.multiRemove([TOPICS_KEY, DIGEST_KEY])
  } catch {
    /* ignore */
  }
}
