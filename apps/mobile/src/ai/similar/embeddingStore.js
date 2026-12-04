// Article embeddings cached on the device, keyed by article id. One entry per
// article so each is embedded once; entries for articles that are no longer
// loaded or favorited are dropped on save.

import AsyncStorage from '@react-native-async-storage/async-storage'

const KEY = '@feedown_embeddings_v1'
// ~1.4 KB each, so ~1 MB at the cap (Android's AsyncStorage is 6 MB in total)
const MAX_ENTRIES = 700

// { modelId, vectors: { [articleId]: base64 } }
export async function loadEmbeddings(modelId) {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    if (!raw) return {}
    const data = JSON.parse(raw)
    // Vectors from another model are not comparable
    if (data?.modelId !== modelId) return {}
    return data.vectors ?? {}
  } catch {
    return {}
  }
}

// keepIds: ids still in use; others are dropped. Newest entries win at the cap.
export async function saveEmbeddings(modelId, vectors, keepIds) {
  const keep = new Set(keepIds)
  const entries = Object.entries(vectors).filter(([id]) => keep.has(id))
  const trimmed = entries.slice(Math.max(0, entries.length - MAX_ENTRIES))
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ modelId, vectors: Object.fromEntries(trimmed) }))
  } catch (e) {
    console.warn('[similar] saving embeddings failed:', e?.message ?? e)
  }
}

export async function clearEmbeddings() {
  try {
    await AsyncStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
