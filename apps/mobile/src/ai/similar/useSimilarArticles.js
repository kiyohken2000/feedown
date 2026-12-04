// "For you" marks: which loaded articles are close to the favorites.
// Returns Map articleId → score (empty when off, not downloaded, or with
// fewer than SIMILAR_MIN_FAVORITES favorites).

import { useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useAi } from '../../contexts/AiContext'
import { FeedsContext } from '../../contexts/FeedsContext'
import { BGE_M3_EMBEDDING_MODEL } from '../llama/models'
import { embedTexts } from './embedder'
import { loadEmbeddings, saveEmbeddings } from './embeddingStore'
import {
  SIMILAR_MIN_FAVORITES,
  decodeVector,
  embedTextOf,
  encodeVector,
  pickSimilar,
} from './similarity'

const MODEL = BGE_M3_EMBEDDING_MODEL
// Let the list settle (refresh, paging) before embedding
const DEBOUNCE_MS = 1500
// Texts per pass; the next pass starts right after, so a first run over a
// long list does not hold the model for one long stretch
const MAX_PER_PASS = 40

const EMPTY = new Map()

export function useSimilarArticles(articles) {
  const { settings, llamaActive } = useAi()
  const { favorites, fetchFavorites } = useContext(FeedsContext)
  const enabled = !!(settings.similarEnabled && settings.similarDownloaded)
  const [marks, setMarks] = useState(EMPTY)
  const [pass, setPass] = useState(0)
  const vectorsRef = useRef(null)
  const fetchedFavoritesRef = useRef(false)

  // Favorites are otherwise loaded only by the Favorites tab
  useEffect(() => {
    if (enabled && !fetchedFavoritesRef.current) {
      fetchedFavoritesRef.current = true
      fetchFavorites()
    }
  }, [enabled, fetchFavorites])

  const articleKey = articles.map((a) => a.id).join(',')
  const favoriteKey = favorites.map((f) => f.articleId).join(',')

  useEffect(() => {
    if (!enabled || favorites.length < SIMILAR_MIN_FAVORITES) {
      setMarks(EMPTY)
      return undefined
    }
    // Translation (llama.rn) holds the memory; try again when it is done
    if (llamaActive) return undefined

    let cancelled = false
    const timer = setTimeout(async () => {
      if (AppState.currentState !== 'active') return
      if (!vectorsRef.current) vectorsRef.current = await loadEmbeddings(MODEL.id)
      const vectors = vectorsRef.current

      const favoriteIds = new Set(favorites.map((f) => f.articleId))
      const items = [
        ...favorites.map((f) => ({ id: f.articleId, title: f.title, description: f.description })),
        ...articles.filter((a) => !favoriteIds.has(a.id)),
      ]
      const missing = items.filter((it) => !vectors[it.id])
      const batch = missing.slice(0, MAX_PER_PASS)
      if (batch.length > 0) {
        try {
          const vecs = await embedTexts(MODEL, batch.map(embedTextOf))
          vecs.forEach((v, i) => {
            if (v) vectors[batch[i].id] = encodeVector(v)
          })
        } catch (e) {
          console.warn('[similar] embedding failed:', e?.message ?? e)
          return
        }
        await saveEmbeddings(MODEL.id, vectors, items.map((it) => it.id))
      }
      if (cancelled) return

      const favoriteVecs = favorites
        .map((f) => vectors[f.articleId])
        .filter(Boolean)
        .map(decodeVector)
      const candidates = articles
        .filter((a) => !favoriteIds.has(a.id) && vectors[a.id])
        .map((a) => ({ id: a.id, vec: decodeVector(vectors[a.id]) }))
      const picked = pickSimilar(favoriteVecs, candidates)
      console.log(
        `[similar] embedded ${batch.length}, ${missing.length - batch.length} left; marked ${picked.size} of ${candidates.length} (favorites ${favoriteVecs.length})`,
      )
      if (__DEV__ && picked.size > 0) {
        const titles = articles.filter((a) => picked.has(a.id)).map((a) => `  ${picked.get(a.id).toFixed(3)} ${a.title}`)
        console.log(`[similar] marked:\n${titles.join('\n')}`)
      }
      setMarks(picked)
      if (missing.length > batch.length) setPass((p) => p + 1)
    }, DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
    // articleKey / favoriteKey stand for the lists' contents
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, articleKey, favoriteKey, llamaActive, pass])

  // Forget the in-memory cache when the feature is turned off (the model or
  // its cache may be deleted meanwhile)
  useEffect(() => {
    if (!enabled) vectorsRef.current = null
  }, [enabled])

  return marks
}
