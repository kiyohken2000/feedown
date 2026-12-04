// #28 Later tab: articles saved for later, newest first, each with the days
// left before it expires. Opening one takes it out of the list (the article
// screen can put it back); long-press removes it without opening.

import React, { useCallback } from 'react'
import { Alert, FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { colors, fontSize, getThemeColors } from '../../theme'
import { useTheme } from '../../contexts/ThemeContext'
import { useReadLater } from '../../contexts/ReadLaterContext'
import ScreenTemplate from '../../components/ScreenTemplate'
import { daysLeft, daysLeftLabel } from '../../utils/readLater'

export default function Later() {
  const navigation = useNavigation()
  const { isDarkMode } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const { items, removeFromLater, clearLater } = useReadLater()

  // Empty the whole list (the articles stay read)
  const confirmClear = useCallback(() => {
    Alert.alert('Clear Later', `Remove all ${items.length} articles from Later?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clearLater },
    ])
  }, [items.length, clearLater])

  const openArticle = useCallback((article) => {
    navigation.navigate('LaterDetail', { article })
  }, [navigation])

  const confirmRemove = useCallback((article) => {
    Alert.alert('Remove from Later', `Remove "${article.title}" from Later?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removeFromLater(article.id) },
    ])
  }, [removeFromLater])

  const renderItem = ({ item }) => {
    const { article } = item
    const soon = daysLeft(item) <= 1
    return (
      <TouchableOpacity
        style={[styles.card, { backgroundColor: theme.card }]}
        onPress={() => openArticle(article)}
        onLongPress={() => confirmRemove(article)}
        activeOpacity={0.7}
      >
        {article.imageUrl ? (
          <Image source={{ uri: article.imageUrl }} style={styles.thumbnail} resizeMode="cover" />
        ) : (
          <View style={[styles.thumbnail, styles.noThumbnail, { backgroundColor: theme.border }]}>
            <Text style={[styles.noThumbnailText, { color: theme.textMuted }]}>No image</Text>
          </View>
        )}
        <View style={styles.content}>
          <View style={styles.meta}>
            <Text style={styles.feedTitle} numberOfLines={1}>
              {article.feedTitle || 'Unknown Feed'}
            </Text>
            <Text style={[styles.daysLeft, { color: soon ? colors.redSecondary : theme.textMuted }]}>
              {daysLeftLabel(item)}
            </Text>
          </View>
          <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>
            {article.title}
          </Text>
          <Text style={[styles.description, { color: theme.textSecondary }]} numberOfLines={2}>
            {article.description || ''}
          </Text>
        </View>
      </TouchableOpacity>
    )
  }

  return (
    <ScreenTemplate>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={styles.headerTitle}>Later</Text>
        <View style={styles.headerRight}>
          {items.length > 0 && (
            <TouchableOpacity onPress={confirmClear} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.clearText}>Clear</Text>
            </TouchableOpacity>
          )}
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{items.length} saved</Text>
          </View>
        </View>
      </View>
      <FlatList
        data={items}
        renderItem={renderItem}
        keyExtractor={(item) => item.article.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={(
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>🕒</Text>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>Nothing saved for later</Text>
            <Text style={[styles.emptyText, { color: theme.textSecondary }]}>
              Long-press an article in Articles and choose Read Later. It is marked
              read there and waits here until you open it or it expires.
            </Text>
          </View>
        )}
        showsVerticalScrollIndicator={false}
      />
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
  },
  headerTitle: { fontSize: fontSize.xxLarge, fontWeight: 'bold', color: colors.primary },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  clearText: { color: colors.redSecondary, fontSize: fontSize.middle, fontWeight: '600' },
  countBadge: { backgroundColor: colors.primary, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12 },
  countText: { color: colors.white, fontSize: fontSize.small, fontWeight: '600' },
  listContent: { paddingHorizontal: 12, paddingVertical: 8, flexGrow: 1 },
  card: {
    borderRadius: 12,
    marginVertical: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    flexDirection: 'row',
    padding: 12,
  },
  thumbnail: { width: 90, height: 90, borderRadius: 8 },
  noThumbnail: { justifyContent: 'center', alignItems: 'center' },
  noThumbnailText: { fontSize: fontSize.small },
  content: { flex: 1, marginLeft: 12, justifyContent: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  feedTitle: { color: colors.primary, fontSize: fontSize.small, fontWeight: '600', flex: 1 },
  daysLeft: { fontSize: fontSize.small, marginLeft: 8 },
  title: { fontSize: fontSize.large, fontWeight: '600', marginBottom: 4, lineHeight: 22 },
  description: { fontSize: fontSize.small, lineHeight: 18 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40, paddingTop: 100 },
  emptyIcon: { fontSize: 48, marginBottom: 16 },
  emptyTitle: { fontSize: fontSize.xLarge, fontWeight: '600', marginBottom: 8 },
  emptyText: { fontSize: fontSize.middle, textAlign: 'center', lineHeight: 22 },
})
