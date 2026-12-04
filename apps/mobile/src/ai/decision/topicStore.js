// Cached topic scores: articleId → { [topicKey]: p }. Each article and topic
// is judged once; entries for articles no longer loaded are dropped on save.

import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = '@feedown_topic_scores_v1'
const MAX_ENTRIES = 1000

export async function loadTopicScores(modelId) {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (!raw) return {}
    const data = JSON.parse(raw)
    if (data?.modelId !== modelId) return {}
    return data.scores ?? {}
  } catch {
    return {}
  }
}

export async function saveTopicScores(modelId, scores, keepIds) {
  const keep = new Set(keepIds)
  const entries = Object.entries(scores).filter(([id]) => keep.has(id))
  const trimmed = entries.slice(Math.max(0, entries.length - MAX_ENTRIES))
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ modelId, scores: Object.fromEntries(trimmed) }))
  } catch (e) {
    console.warn('[topics] saving scores failed:', e?.message ?? e)
  }
}

export async function clearTopicScores() {
  try {
    await AsyncStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
