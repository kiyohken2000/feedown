import React, { useContext, useEffect, useCallback, useState, useMemo, useRef } from 'react'
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  Image,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native'
import { useNavigation, useFocusEffect } from '@react-navigation/native'
import { Dropdown } from 'react-native-element-dropdown'
import { colors, fontSize, getThemeColors } from '../../theme'
import { FeedsContext } from '../../contexts/FeedsContext'
import { UserContext } from '../../contexts/UserContext'
import { useTheme } from '../../contexts/ThemeContext'
import ScreenTemplate from '../../components/ScreenTemplate'
import { showToast, showErrorToast } from '../../utils/showToast'
import NotificationBell from './NotificationBell'
import FeedIcon from '../../components/FeedIcon'
import { loadBgSettings } from '../../utils/backgroundRefresh'
import { keywordRanges, matchKeyword } from '../../utils/newArticleNotifications'
import { useSimilarArticles } from '../../ai/similar/useSimilarArticles'
import { useReadLater } from '../../contexts/ReadLaterContext'
import { useAi } from '../../contexts/AiContext'
import { useTopicHighlights } from '../../ai/decision/useTopicHighlights'

export default function Home() {
  const navigation = useNavigation()
  const { user } = useContext(UserContext)
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const {
    articles,
    readArticles,
    feeds,
    isLoading,
    isRefreshing,
    error,
    hasMore,
    cacheFallback,
    refreshAll,
    fetchArticles,
    markAsRead,
    batchMarkAsRead,
  } = useContext(FeedsContext)

  const [filter, setFilter] = useState('all') // 'all', 'unread', 'read'
  const [selectedFeedId, setSelectedFeedId] = useState(null) // null = All Feeds
  const [isMarkingAllRead, setIsMarkingAllRead] = useState(false)
  // Notification keywords (27d), also used to highlight matching articles
  const [keywords, setKeywords] = useState([])
  const isFirstFocus = useRef(true)
  const fetchArticlesRef = useRef(fetchArticles)
  const flatListRef = useRef(null)

  // Keep ref updated with latest fetchArticles
  useEffect(() => {
    fetchArticlesRef.current = fetchArticles
  }, [fetchArticles])

  // Scroll to top when tab is tapped while already focused
  useEffect(() => {
    const unsubscribe = navigation.getParent()?.addListener('tabPress', (e) => {
      if (navigation.isFocused()) {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: true })
      }
    })
    return unsubscribe
  }, [navigation])

  // Initial load
  useEffect(() => {
    if (user) {
      refreshAll()
    }
  }, [user])

  // Refresh when tab is focused (fixes stale data after Clear All Data)
  useFocusEffect(
    useCallback(() => {
      // Skip first focus (already handled by initial load)
      if (isFirstFocus.current) {
        isFirstFocus.current = false
        return
      }
      // Refresh articles when returning to this tab
      if (user) {
        fetchArticlesRef.current(true)
      }
    }, [user])
  )

  // Re-read the keywords on every focus: they are edited on the settings screen
  useFocusEffect(
    useCallback(() => {
      let active = true
      loadBgSettings().then((settings) => {
        if (active) setKeywords(settings.keywords)
      })
      return () => {
        active = false
      }
    }, [])
  )

  // Article id → { label, ranges } for titles that match a keyword. Same
  // matching as the keyword notification, so the highlight and the alert
  // agree. Muted feeds are still highlighted: muting only turns off their
  // notifications.
  const keywordMatches = useMemo(() => {
    const map = new Map()
    if (keywords.length === 0) return map
    articles.forEach((article) => {
      const keyword = matchKeyword(article.title, keywords)
      if (!keyword) return
      map.set(article.id, {
        // NFKC so a full-width keyword ("ＩＰＨＯＮＥ") fits the chip
        label: keyword.normalize('NFKC'),
        // Every keyword found in the title gets the marker, not just the first
        ranges: keywords
          .flatMap((k) => keywordRanges(article.title, k))
          .sort((a, b) => a[0] - b[0])
          .filter((r, i, all) => i === 0 || r[0] >= all[i - 1][1]),
      })
    })
    return map
  }, [articles, keywords])

  // "For you": articles close to the favorites (on-device embeddings, opt-in
  // in AI Settings)
  const similarMarks = useSimilarArticles(articles)
  // #29: entry to Today's Digest, once both models it needs are set up
  const { settings: aiSettings } = useAi()
  const digestReady = !!(aiSettings.enabled && aiSettings.downloadEnabled && aiSettings.d1Downloaded)
  const renderDigestEntry = () => (digestReady ? (
    <TouchableOpacity
      style={[styles.digestEntry, { backgroundColor: theme.card, borderColor: theme.border }]}
      onPress={() => navigation.navigate('Digest')}
      accessibilityRole="button"
    >
      <Text style={styles.digestEntryText}>✨ Today's Digest</Text>
      <Text style={[styles.digestEntryHint, { color: theme.textMuted }]}>Latest articles by topic ›</Text>
    </TouchableOpacity>
  ) : null)

  // #25: unread articles about the topics picked in AI Settings (d1 2B)
  const topicMatches = useTopicHighlights(articles)

  // The title with the keyword parts in a marker-style background
  const renderTitle = (title, ranges) => {
    if (!ranges || ranges.length === 0) return title
    const parts = []
    let pos = 0
    ranges.forEach(([start, end]) => {
      if (start > pos) parts.push(title.slice(pos, start))
      parts.push(
        <Text key={start} style={isDarkMode ? styles.keywordMarkerDark : styles.keywordMarker}>
          {title.slice(start, end)}
        </Text>
      )
      pos = end
    })
    if (pos < title.length) parts.push(title.slice(pos))
    return parts
  }

  // Show error toast
  useEffect(() => {
    if (error) {
      showErrorToast({ title: 'Error', body: error })
    }
  }, [error])

  // Feed dropdown options
  const feedOptions = useMemo(() => {
    const options = [{ label: 'All Feeds', value: null }]
    feeds.forEach(feed => {
      options.push({ label: feed.title || feed.url, value: feed.id })
    })
    return options
  }, [feeds])

  // Filter articles based on selected filter and feed
  const filteredArticles = useMemo(() => {
    let result = articles

    // Filter by feed
    if (selectedFeedId) {
      result = result.filter(article => article.feedId === selectedFeedId)
    }

    // Filter by read status
    if (filter === 'unread') {
      result = result.filter(article => !readArticles.has(article.id))
    } else if (filter === 'read') {
      result = result.filter(article => readArticles.has(article.id))
    }

    return result
  }, [articles, filter, readArticles, selectedFeedId])

  // Calculate unread count
  const unreadCount = useMemo(() => {
    return articles.filter(a => !readArticles.has(a.id)).length
  }, [articles, readArticles])

  // Handle refresh
  const handleRefresh = useCallback(async () => {
    await refreshAll()
  }, [refreshAll])

  // Handle load more
  const handleLoadMore = useCallback(() => {
    if (hasMore && !isLoading && !isRefreshing) {
      fetchArticles(false)
    }
  }, [hasMore, isLoading, isRefreshing, fetchArticles])

  // Handle mark all as read
  const handleMarkAllRead = useCallback(async () => {
    if (unreadCount === 0) return

    const unreadArticleIds = articles
      .filter(article => !readArticles.has(article.id))
      .map(a => a.id)

    if (unreadArticleIds.length === 0) return

    setIsMarkingAllRead(true)
    try {
      await batchMarkAsRead(unreadArticleIds)
      showToast({ title: 'Done', body: `Marked ${unreadArticleIds.length} articles as read` })
    } catch (err) {
      showErrorToast({ title: 'Error', body: 'Failed to mark all as read' })
    } finally {
      setIsMarkingAllRead(false)
    }
  }, [articles, readArticles, unreadCount, batchMarkAsRead])

  // Navigate to article detail
  const handleArticlePress = useCallback((article) => {
    navigation.navigate('ArticleDetail', { article })
  }, [navigation])

  // Handle long press to mark as read
  // Long-press: save for later (#28, also marks it read) or just mark read
  const { isLater, addToLater, removeFromLater } = useReadLater()
  const handleLongPress = useCallback((article) => {
    const isRead = readArticles.has(article.id)
    const later = isLater(article.id)
    const buttons = [
      later
        ? {
            text: 'Remove from Later',
            onPress: () => {
              removeFromLater(article.id)
              showToast({ title: 'Removed', body: 'Removed from Later' })
            },
          }
        : {
            text: 'Read Later',
            onPress: () => {
              addToLater(article)
              showToast({ title: 'Saved for later', body: article.title })
            },
          },
    ]
    if (!isRead) {
      buttons.push({
        text: 'Mark as Read',
        onPress: () => {
          markAsRead(article.id)
          showToast({ title: 'Marked as read', body: article.title })
        },
      })
    }
    buttons.push({ text: 'Cancel', style: 'cancel' })
    Alert.alert(article.title, null, buttons)
  }, [readArticles, markAsRead, isLater, addToLater, removeFromLater])

  // Get relative time string
  const getRelativeTime = (dateString) => {
    if (!dateString) return ''

    const now = new Date()
    const date = new Date(dateString)
    const diffInSeconds = Math.floor((now - date) / 1000)

    if (diffInSeconds < 60) {
      return 'just now'
    } else if (diffInSeconds < 3600) {
      const minutes = Math.floor(diffInSeconds / 60)
      return `${minutes}m`
    } else if (diffInSeconds < 86400) {
      const hours = Math.floor(diffInSeconds / 3600)
      return `${hours}h`
    } else if (diffInSeconds < 604800) {
      const days = Math.floor(diffInSeconds / 86400)
      return `${days}d`
    } else {
      return date.toLocaleDateString()
    }
  }

  // "2h ago" for the offline banner
  const describeAge = (time) => {
    const minutes = Math.floor((Date.now() - time) / 60000)
    if (!time || minutes < 0) return 'earlier'
    if (minutes < 1) return 'just now'
    if (minutes < 60) return `${minutes}m ago`
    const hours = Math.floor(minutes / 60)
    if (hours < 24) return `${hours}h ago`
    return `${Math.floor(hours / 24)}d ago`
  }

  // Get feed by ID
  const getFeed = (feedId) => {
    return feeds.find(f => f.id === feedId)
  }

  // Render article item
  const renderArticle = ({ item: article }) => {
    const isRead = readArticles.has(article.id)
    const feed = getFeed(article.feedId)
    const match = keywordMatches.get(article.id)
    const keyword = match?.label
    const forYou = similarMarks.has(article.id)
    // One chip keeps the meta row on one line; the rest go to the label
    const topics = topicMatches.get(article.id)

    return (
      <TouchableOpacity
        style={[
          styles.articleCard,
          { backgroundColor: theme.card },
          isRead && styles.articleCardRead,
        ]}
        onPress={() => handleArticlePress(article)}
        onLongPress={() => handleLongPress(article)}
        activeOpacity={0.7}
      >
        {article.imageUrl ? (
          <Image
            source={{ uri: article.imageUrl }}
            style={styles.thumbnail}
            resizeMode="cover"
          />
        ) : (
          <View style={[styles.noThumbnail, { backgroundColor: theme.border }]}>
            <Text style={[styles.noThumbnailText, { color: theme.textMuted }]}>No image</Text>
          </View>
        )}
        <View style={styles.articleContent}>
          <View style={styles.articleMeta}>
            <FeedIcon
              uri={feed?.faviconUrl}
              title={article.feedTitle || feed?.title}
              size={14}
              radius={2}
              style={styles.favicon}
            />
            <Text style={styles.feedTitle} numberOfLines={1}>
              {article.feedTitle || 'Unknown Feed'}
            </Text>
            <Text style={[styles.dot, { color: theme.textMuted }]}>-</Text>
            <Text style={[styles.time, { color: theme.textMuted }]}>{getRelativeTime(article.publishedAt)}</Text>
            {keyword && (
              <View style={styles.keywordChip} accessibilityLabel={`Matches keyword ${keyword}`}>
                <Text style={styles.keywordChipText} numberOfLines={1}>{keyword}</Text>
              </View>
            )}
            {topics && (
              <View
                style={[styles.topicChip, { backgroundColor: theme.border }]}
                accessibilityLabel={`Topic ${topics.join(', ')}`}
              >
                <Text style={[styles.topicChipText, { color: theme.text }]} numberOfLines={1}>
                  {topics[0]}{topics.length > 1 ? ` +${topics.length - 1}` : ''}
                </Text>
              </View>
            )}
            {forYou && (
              <View style={styles.forYouChip} accessibilityLabel="Similar to your favorites">
                <Text style={styles.forYouChipText} numberOfLines={1}>For you</Text>
              </View>
            )}
          </View>
          <Text style={[styles.articleTitle, { color: theme.text }]} numberOfLines={2}>
            {renderTitle(article.title || '', match?.ranges)}
          </Text>
          <Text style={[styles.articleDescription, { color: theme.textSecondary }]} numberOfLines={2}>
            {article.description || ''}
          </Text>
        </View>
      </TouchableOpacity>
    )
  }

  // Render footer (loading more)
  const renderFooter = () => {
    if (!hasMore) {
      return filteredArticles.length > 0 ? (
        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: theme.textMuted }]}>No more articles</Text>
        </View>
      ) : null
    }

    if (isLoading && filteredArticles.length > 0) {
      return (
        <View style={styles.footer}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )
    }

    return null
  }

  // Render empty state
  const renderEmpty = () => {
    if (isLoading || isRefreshing) return null

    if (filter === 'unread' && articles.length > 0) {
      return (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>All caught up!</Text>
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            No unread articles. Pull to refresh for new content.
          </Text>
        </View>
      )
    }

    if (filter === 'read' && articles.length > 0) {
      return (
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>No read articles</Text>
          <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
            Articles you've read will appear here.
          </Text>
        </View>
      )
    }

    return (
      <View style={styles.emptyContainer}>
        <Text style={[styles.emptyTitle, { color: theme.text }]}>No articles yet</Text>
        <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
          Add some feeds in the Feeds tab to get started.{'\n'}
          Pull down to refresh and fetch new articles.
        </Text>
      </View>
    )
  }

  return (
    <ScreenTemplate>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={styles.headerTitle}>FeedOwn</Text>
        <View style={styles.headerRight}>
          <Dropdown
            style={[styles.feedDropdown, { backgroundColor: theme.card, borderColor: theme.border }]}
            placeholderStyle={[styles.feedDropdownText, { color: theme.text }]}
            selectedTextStyle={[styles.feedDropdownText, { color: theme.text }]}
            containerStyle={[styles.feedDropdownList, { backgroundColor: theme.card }]}
            itemTextStyle={{ color: theme.text }}
            activeColor={isDarkMode ? '#333' : '#f0f0f0'}
            data={feedOptions}
            maxHeight={300}
            labelField="label"
            valueField="value"
            placeholder="All Feeds"
            value={selectedFeedId}
            onChange={item => setSelectedFeedId(item.value)}
          />
          {/* Number only, to leave room for the bell on narrow phones (13 mini) */}
          <View
            style={[styles.unreadBadge, unreadCount === 0 && styles.allReadBadge]}
            accessibilityLabel={unreadCount > 0 ? `${unreadCount} unread` : 'All read'}
          >
            <Text style={styles.unreadText}>
              {unreadCount > 0 ? unreadCount : '✓'}
            </Text>
          </View>
          <NotificationBell color={theme.textMuted} />
        </View>
      </View>

      {/* Filter and Actions Bar */}
      <View style={[styles.filterBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <View style={styles.filterButtons}>
          <TouchableOpacity
            style={[styles.filterButton, { backgroundColor: theme.card }, filter === 'all' && styles.filterButtonActive]}
            onPress={() => setFilter('all')}
          >
            <Text style={[styles.filterButtonText, filter === 'all' && styles.filterButtonTextActive]}>
              All
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.filterButton, { backgroundColor: theme.card }, filter === 'unread' && styles.filterButtonActive]}
            onPress={() => setFilter('unread')}
          >
            <Text style={[styles.filterButtonText, filter === 'unread' && styles.filterButtonTextActive]}>
              Unread
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.filterButton, { backgroundColor: theme.card }, filter === 'read' && styles.filterButtonActive]}
            onPress={() => setFilter('read')}
          >
            <Text style={[styles.filterButtonText, filter === 'read' && styles.filterButtonTextActive]}>
              Read
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.markAllButton, (unreadCount === 0 || isMarkingAllRead) && styles.markAllButtonDisabled]}
          onPress={handleMarkAllRead}
          disabled={unreadCount === 0 || isMarkingAllRead}
        >
          {isMarkingAllRead ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Text style={styles.markAllButtonText}>Mark All Read</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Fetching failed: the list is the offline copy (#8) */}
      {cacheFallback && (
        <View
          testID="home-offline-banner"
          style={[styles.offlineBanner, { backgroundColor: theme.card, borderBottomColor: theme.border }]}
        >
          <Text style={[styles.offlineBannerText, { color: theme.textSecondary }]} numberOfLines={1}>
            {cacheFallback.offline ? 'Offline' : "Can't reach the server"}
            {' — showing articles from '}
            {describeAge(cacheFallback.syncedAt)}
          </Text>
        </View>
      )}

      <FlatList
        ref={flatListRef}
        data={filteredArticles}
        renderItem={renderArticle}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={renderDigestEntry}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.3}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={renderEmpty}
        showsVerticalScrollIndicator={false}
      />

      {isLoading && articles.length === 0 && (
        <View style={[styles.loadingOverlay, { backgroundColor: isDarkMode ? 'rgba(18, 18, 18, 0.9)' : 'rgba(255, 255, 255, 0.9)' }]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: theme.textSecondary }]}>Loading articles...</Text>
        </View>
      )}
    </ScreenTemplate>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.grayLight,
  },
  // Feed dropdown
  feedDropdown: {
    width: 120,
    height: 32,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  feedDropdownText: {
    fontSize: fontSize.small,
  },
  feedDropdownList: {
    borderRadius: 8,
    marginTop: 4,
    width: 180,
    marginLeft: -60,
  },
  headerTitle: {
    fontSize: fontSize.xxLarge,
    fontWeight: 'bold',
    color: colors.primary,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  unreadBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  allReadBadge: {
    backgroundColor: '#28a745',
  },
  unreadText: {
    color: colors.white,
    fontSize: fontSize.small,
    fontWeight: '600',
  },
  // Filter bar
  filterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.grayLight,
    backgroundColor: colors.white,
  },
  filterButtons: {
    flexDirection: 'row',
    gap: 6,
  },
  filterButton: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  filterButtonActive: {
    backgroundColor: colors.primary,
  },
  filterButtonText: {
    fontSize: fontSize.small,
    fontWeight: '600',
    color: colors.primary,
  },
  filterButtonTextActive: {
    color: colors.white,
  },
  markAllButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#28a745',
    minWidth: 100,
    alignItems: 'center',
  },
  markAllButtonDisabled: {
    backgroundColor: colors.gray,
    opacity: 0.6,
  },
  markAllButtonText: {
    fontSize: fontSize.small,
    fontWeight: '600',
    color: colors.white,
  },
  offlineBanner: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderBottomWidth: 1,
    alignItems: 'center',
  },
  offlineBannerText: {
    fontSize: fontSize.small,
  },
  // List
  listContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexGrow: 1,
  },
  articleCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    marginVertical: 6,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    flexDirection: 'row',
    padding: 12,
  },
  articleCardRead: {
    opacity: 0.6,
  },
  // Highlighter-pen marker on the keyword in the title
  keywordMarker: {
    backgroundColor: 'rgba(255, 107, 53, 0.28)',
  },
  // On the dark card the light marker sinks in: stronger, with lighter text
  keywordMarkerDark: {
    backgroundColor: 'rgba(255, 107, 53, 0.55)',
    color: '#ffffff',
  },
  keywordChip: {
    marginLeft: 6,
    maxWidth: 90,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  keywordChipText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: '600',
  },
  topicChip: {
    marginLeft: 6,
    maxWidth: 110,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
  },
  topicChipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  digestEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 6,
    marginBottom: 2,
  },
  digestEntryText: {
    color: colors.primary,
    fontSize: fontSize.middle,
    fontWeight: '700',
  },
  digestEntryHint: {
    fontSize: fontSize.small,
  },
  forYouChip: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 0,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  forYouChipText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  thumbnail: {
    width: 90,
    height: 90,
    backgroundColor: colors.grayLight,
    borderRadius: 8,
  },
  noThumbnail: {
    width: 90,
    height: 90,
    backgroundColor: colors.grayLight,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noThumbnailText: {
    color: colors.gray,
    fontSize: fontSize.xSmall,
  },
  articleContent: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'center',
  },
  articleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  favicon: {
    width: 14,
    height: 14,
    borderRadius: 2,
    marginRight: 6,
  },
  feedTitle: {
    color: colors.primary,
    fontSize: fontSize.small,
    fontWeight: '600',
    flex: 1,
  },
  dot: {
    color: colors.gray,
    marginHorizontal: 6,
  },
  time: {
    color: colors.gray,
    fontSize: fontSize.small,
  },
  articleTitle: {
    fontSize: fontSize.large,
    fontWeight: '600',
    color: colors.black,
    marginBottom: 4,
    lineHeight: 22,
  },
  articleDescription: {
    fontSize: fontSize.small,
    color: colors.gray,
    lineHeight: 18,
  },
  footer: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  footerText: {
    color: colors.gray,
    fontSize: fontSize.small,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
    paddingTop: 100,
  },
  emptyTitle: {
    fontSize: fontSize.xLarge,
    fontWeight: '600',
    color: colors.black,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: fontSize.normal,
    color: colors.gray,
    textAlign: 'center',
    lineHeight: 22,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
  },
  loadingText: {
    marginTop: 12,
    fontSize: fontSize.normal,
    color: colors.gray,
  },
})
