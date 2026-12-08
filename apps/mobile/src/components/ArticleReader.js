import React, { useMemo } from 'react'
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
  Text,
  ScrollView,
  useWindowDimensions,
  Linking,
  Platform,
  Pressable,
} from 'react-native'
import RenderHtml from 'react-native-render-html'
import { colors, fontSize, getThemeColors } from '../theme'
import { useTheme } from '../contexts/ThemeContext'
import ArticleTranslatedView from './article/ArticleTranslatedView'
import { imageUrlFromAttributes, resolveUrl, showImageMenu } from '../utils/articleImages'
import { showToast, showErrorToast } from '../utils/showToast'

// Href of the <a> an image sits in, if any
function enclosingHref(tnode) {
  for (let n = tnode.parent; n; n = n.parent) {
    if (n.tagName === 'a') return n.attributes?.href || null
  }
  return null
}

function notifyImageResult({ ok, title, body }) {
  if (ok) showToast({ title, body })
  else showErrorToast({ title, body })
}

// baseUrl: the article URL, to resolve relative image URLs (#33)
export default function ArticleReader({ article, onLinkPress, translation, baseUrl }) {
  const { width } = useWindowDimensions()
  const { isDarkMode, getFontSizeConfig } = useTheme()
  const theme = getThemeColors(isDarkMode)
  const fontConfig = getFontSizeConfig()
  const contentWidth = width - 32

  // Define tag styles for rendering HTML
  const tagsStyles = useMemo(() => ({
    body: {
      color: theme.text,
      fontSize: fontConfig.bodySize,
      lineHeight: fontConfig.lineHeight,
    },
    p: {
      marginBottom: 16,
      color: theme.text,
    },
    h1: {
      fontSize: 26,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 16,
      marginTop: 24,
    },
    h2: {
      fontSize: 22,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 14,
      marginTop: 20,
    },
    h3: {
      fontSize: 19,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 12,
      marginTop: 18,
    },
    h4: {
      fontSize: 17,
      fontWeight: 'bold',
      color: theme.text,
      marginBottom: 10,
      marginTop: 16,
    },
    a: {
      color: colors.primary,
      textDecorationLine: 'underline',
    },
    img: {
      marginVertical: 16,
    },
    figure: {
      marginVertical: 16,
      marginHorizontal: 0,
    },
    figcaption: {
      fontSize: 14,
      color: theme.textMuted,
      textAlign: 'center',
      marginTop: 8,
    },
    blockquote: {
      borderLeftWidth: 4,
      borderLeftColor: colors.primary,
      paddingLeft: 16,
      marginVertical: 16,
      marginHorizontal: 0,
      fontStyle: 'italic',
      color: theme.textSecondary,
    },
    pre: {
      backgroundColor: isDarkMode ? '#1e1e1e' : '#f5f5f5',
      padding: 12,
      borderRadius: 8,
      marginVertical: 16,
      overflow: 'scroll',
    },
    code: {
      fontFamily: 'monospace',
      fontSize: 14,
      backgroundColor: isDarkMode ? '#1e1e1e' : '#f5f5f5',
      paddingHorizontal: 4,
      paddingVertical: 2,
      borderRadius: 4,
    },
    ul: {
      marginVertical: 12,
      paddingLeft: 20,
    },
    ol: {
      marginVertical: 12,
      paddingLeft: 20,
    },
    li: {
      marginBottom: 8,
      color: theme.text,
    },
    table: {
      marginVertical: 16,
      borderWidth: 1,
      borderColor: theme.border,
    },
    th: {
      backgroundColor: isDarkMode ? '#2d2d2d' : '#f0f0f0',
      padding: 8,
      fontWeight: 'bold',
      color: theme.text,
    },
    td: {
      padding: 8,
      borderWidth: 1,
      borderColor: theme.border,
      color: theme.text,
    },
    hr: {
      marginVertical: 24,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    },
    strong: {
      fontWeight: 'bold',
    },
    em: {
      fontStyle: 'italic',
    },
  }), [theme, isDarkMode, fontConfig])

  const openLink = useMemo(
    () => (href) => (onLinkPress ? onLinkPress(href) : Linking.openURL(href)),
    [onLinkPress],
  )

  // Long press on an image: save / share (#33). Web saves from the browser.
  const onImageLongPress = useMemo(
    () => (Platform.OS === 'web' ? null : (url) => showImageMenu(url, notifyImageResult)),
    [],
  )

  // Custom renderers for specific tags
  const renderers = useMemo(() => ({
    // The long press would otherwise also take the tap from an image inside
    // a link, so the tap is passed on to that link here
    img: ({ InternalRenderer, tnode, ...props }) => {
      if (!onImageLongPress) return <InternalRenderer tnode={tnode} {...props} />
      const href = enclosingHref(tnode)
      const url = imageUrlFromAttributes(tnode.attributes, baseUrl)
      return (
        <Pressable
          onLongPress={url ? () => onImageLongPress(url) : undefined}
          onPress={href ? () => openLink(href) : undefined}
          delayLongPress={400}
        >
          <InternalRenderer tnode={tnode} {...props} />
        </Pressable>
      )
    },
    // Custom link handler
    a: ({ TDefaultRenderer, tnode, ...props }) => {
      const href = tnode.attributes.href
      return (
        <TDefaultRenderer
          {...props}
          tnode={tnode}
          onPress={() => {
            if (href) openLink(href)
          }}
        />
      )
    },
  }), [openLink, onImageLongPress, baseUrl])

  // Render props for images
  const renderersProps = useMemo(() => ({
    img: {
      enableExperimentalPercentWidth: true,
    },
  }), [])

  if (!article || !article.content) {
    return (
      <View style={[styles.errorContainer, { backgroundColor: theme.background }]}>
        <Text style={[styles.errorText, { color: theme.textMuted }]}>
          No content available
        </Text>
      </View>
    )
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.contentContainer}
      showsVerticalScrollIndicator={false}
    >
      {/* Article Header */}
      <View style={styles.header}>
        {(() => {
          const displayTitle = translation?.showTranslated && translation?.translatedTitle
            ? translation.translatedTitle
            : article.title
          if (!displayTitle) return null
          return (
            <Text style={[styles.title, { color: theme.text }]}>
              {displayTitle}
            </Text>
          )
        })()}
        {(article.byline || article.siteName) && (
          <Text style={[styles.meta, { color: theme.textMuted }]}>
            {article.byline && article.byline}
            {article.byline && article.siteName && ' • '}
            {article.siteName && article.siteName}
          </Text>
        )}

        {/* Translation controls */}
        {translation?.needsTranslation && (
          <View style={styles.translateRow}>
            {translation.translatedParagraphs ? (
              <View style={styles.toggleRow}>
                <TouchableOpacity
                  onPress={() => translation.setShowTranslated(false)}
                  style={[styles.toggleTab, !translation.showTranslated && { borderBottomColor: colors.primary }]}
                >
                  <Text style={[styles.toggleTabText, { color: !translation.showTranslated ? colors.primary : theme.textMuted }]}>
                    Original
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => translation.setShowTranslated(true)}
                  style={[styles.toggleTab, translation.showTranslated && { borderBottomColor: colors.primary }]}
                >
                  <Text style={[styles.toggleTabText, { color: translation.showTranslated ? colors.primary : theme.textMuted }]}>
                    Translated
                  </Text>
                </TouchableOpacity>
                {translation.isTranslating ? (
                  <View style={styles.translatingRow}>
                    {translation.progress?.total > 0 && (
                      <Text style={[styles.progressText, { color: theme.textMuted }]}>
                        {translation.progress.current}/{translation.progress.total}
                      </Text>
                    )}
                    <ActivityIndicator size="small" color={colors.primary} />
                    <TouchableOpacity
                      onPress={translation.interrupt}
                      style={styles.cancelButton}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={[styles.cancelText, { color: theme.textMuted }]}>✕</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={() => translation.translate({ force: true })}
                    style={styles.regenButton}
                  >
                    <Text style={[styles.regenText, { color: theme.textMuted }]}>↺</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <TouchableOpacity
                onPress={translation.translate}
                disabled={translation.isTranslating || !translation.isModelReady}
                style={[styles.translateButton, { borderColor: colors.primary, opacity: translation.isModelReady ? 1 : 0.4 }]}
              >
                {translation.isTranslating ? (
                  <View style={styles.translateButtonInner}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.translateButtonText, { color: colors.primary, marginLeft: 6 }]}>Translating…</Text>
                  </View>
                ) : (
                  <Text style={[styles.translateButtonText, { color: colors.primary }]}>Translate</Text>
                )}
              </TouchableOpacity>
            )}
            {translation.error && (
              <Text style={[styles.translateError, { color: theme.textMuted }]}>{translation.error}</Text>
            )}
          </View>
        )}
      </View>

      {/* Article Content */}
      <View style={styles.content}>
        {translation?.showTranslated && translation.translatedParagraphs ? (
          <ArticleTranslatedView
            blocks={translation.translatedBlocks}
            paragraphs={translation.translatedParagraphs}
            theme={theme}
            fontConfig={fontConfig}
            onImageLongPress={
              onImageLongPress ? (src) => onImageLongPress(resolveUrl(src, baseUrl)) : undefined
            }
          />
        ) : (
          <RenderHtml
            contentWidth={contentWidth}
            source={{ html: article.content }}
            tagsStyles={tagsStyles}
            renderers={renderers}
            renderersProps={renderersProps}
            enableExperimentalMarginCollapsing={true}
            ignoredDomTags={['source', 'track', 'video', 'audio', 'iframe', 'script', 'style']}
            defaultTextProps={{
              selectable: true,
            }}
          />
        )}
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentContainer: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.grayLight,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    lineHeight: 32,
    marginBottom: 12,
  },
  meta: {
    fontSize: fontSize.normal,
    lineHeight: 22,
  },
  translateRow: {
    marginTop: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
  },
  toggleTab: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    marginRight: 4,
  },
  toggleTabText: {
    fontSize: fontSize.small,
    fontWeight: '600',
  },
  regenButton: {
    marginLeft: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  regenText: {
    fontSize: 16,
  },
  translatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  progressText: {
    fontSize: fontSize.small,
    fontWeight: '600',
    marginRight: 6,
  },
  cancelButton: {
    marginLeft: 8,
    paddingHorizontal: 4,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  translateButton: {
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1.5,
  },
  translateButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  translateButtonText: {
    fontSize: fontSize.small,
    fontWeight: '600',
  },
  translateError: {
    fontSize: fontSize.small,
    marginTop: 6,
  },
  content: {
    flex: 1,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorText: {
    fontSize: fontSize.normal,
    textAlign: 'center',
  },
})
