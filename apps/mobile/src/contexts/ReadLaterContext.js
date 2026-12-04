// #28 Read later, shared by Home (long-press), the Later tab and the article
// screen. Adding marks the article read; opening it from anywhere takes it
// out again (the article screen offers "Keep for Later" to put it back).

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { UserContext } from './UserContext'
import { FeedsContext } from './FeedsContext'
import {
  addItem,
  dropExpired,
  loadReadLater,
  removeItem,
  saveReadLater,
} from '../utils/readLater'

export const ReadLaterContext = createContext({
  items: [],
  count: 0,
  isLater: () => false,
  addToLater: () => {},
  removeFromLater: () => {},
  clearLater: () => {},
})

export function ReadLaterProvider({ children }) {
  const { user } = useContext(UserContext)
  const { markAsRead, readArticles } = useContext(FeedsContext)
  const userId = user?.uid ?? null
  const [items, setItems] = useState([])

  // Load for the signed-in user; expired entries go on load
  useEffect(() => {
    let alive = true
    if (!userId) {
      setItems([])
      return undefined
    }
    loadReadLater(userId).then((loaded) => {
      if (!alive) return
      const fresh = dropExpired(loaded)
      setItems(fresh)
      if (fresh.length !== loaded.length) saveReadLater(userId, fresh)
    })
    return () => { alive = false }
  }, [userId])

  const update = useCallback((fn) => {
    setItems((prev) => {
      const next = fn(prev)
      saveReadLater(userId, next)
      return next
    })
  }, [userId])

  const addToLater = useCallback((article) => {
    update((prev) => addItem(prev, article))
    if (!readArticles.has(article.id)) markAsRead(article.id)
  }, [update, readArticles, markAsRead])

  const removeFromLater = useCallback((articleId) => {
    update((prev) => removeItem(prev, articleId))
  }, [update])

  const clearLater = useCallback(() => {
    update(() => [])
  }, [update])

  // Expired entries also go when the list is used (the app can stay open)
  const visible = useMemo(() => dropExpired(items), [items])
  const ids = useMemo(() => new Set(visible.map((it) => it.article.id)), [visible])
  const isLater = useCallback((articleId) => ids.has(articleId), [ids])

  const value = useMemo(() => ({
    items: visible,
    count: visible.length,
    isLater,
    addToLater,
    removeFromLater,
    clearLater,
  }), [visible, isLater, addToLater, removeFromLater, clearLater])

  return <ReadLaterContext.Provider value={value}>{children}</ReadLaterContext.Provider>
}

export function useReadLater() {
  return useContext(ReadLaterContext)
}
