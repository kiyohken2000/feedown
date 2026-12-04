// #29 Today's digest, pure helpers. Two steps (docs/llama-rn-post-merge-plan.md,
// "#29 今日のまとめ（2 段階）"): d1 2B sorts the recent articles into topics
// with one `choice` question each, then the generation model summarizes each
// topic from that topic's articles only. Asking a 1-2B model to sort and
// summarize thirty articles at once did not work with either model.

import { HIGHLIGHT_TOPICS } from './topics'

export const DIGEST_ARTICLE_COUNT = 30
export const OTHER_TOPIC = 'other'
// A topic with one article is only that article said again, and the small
// models got single-article summaries wrong in the simulator (2026-12-04):
// those topics list the title only
export const MIN_ARTICLES_TO_SUMMARIZE = 2

export function shouldSummarize(topic) {
  return topic.articles.length >= MIN_ARTICLES_TO_SUMMARIZE
}

// The highlight topics plus the general-news ones that fell into "other" in
// the bench (sports, weather, health, culture)
export const DIGEST_TOPICS = [
  ...HIGHLIGHT_TOPICS.map((t) => ({
    key: t.key,
    label: t.label,
    // "この記事は人工知能（…）の話題ですか？" → "人工知能（…）"
    description: t.question.replace(/^この記事は/, '').replace(/の話題ですか？$/, ''),
  })),
  { key: 'sports', label: 'Sports', description: 'スポーツ' },
  { key: 'weather', label: 'Weather & Disasters', description: '天気、気象、災害' },
  { key: 'life', label: 'Health & Life', description: '健康、暮らし、生活の工夫' },
  { key: 'culture', label: 'Arts & Culture', description: '美術、音楽、本などの文化' },
]

export const DIGEST_CRITERIA = Object.fromEntries([
  ...DIGEST_TOPICS.map((t) => [t.key, t.description]),
  [OTHER_TOPIC, 'どれにも当てはまらない'],
])

export const DIGEST_QUESTION = {
  type: 'choice',
  instructions: 'この記事の話題はどれですか？',
  criteria: DIGEST_CRITERIA,
}

function plainText(html, max) {
  return (html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}

export function digestStateOf({ title, description }) {
  const desc = plainText(description, 400)
  return desc ? `${title || ''}\n${desc}` : title || ''
}

// The newest articles by publish date
export function recentArticles(articles, n = DIGEST_ARTICLE_COUNT) {
  return [...articles]
    .sort((a, b) => new Date(b.publishedAt ?? 0) - new Date(a.publishedAt ?? 0))
    .slice(0, n)
}

// assignments: { [articleId]: topicKey }. Topics with more articles first;
// "other" last, without a summary.
export function groupDigest(articles, assignments) {
  const byKey = new Map()
  for (const a of articles) {
    const key = assignments[a.id]
    if (!key) continue
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push(a)
  }
  const topics = DIGEST_TOPICS.filter((t) => byKey.has(t.key))
    .map((t) => ({ key: t.key, label: t.label, description: t.description, articles: byKey.get(t.key) }))
    .sort((a, b) => b.articles.length - a.articles.length)
  const other = byKey.get(OTHER_TOPIC) ?? []
  return { topics, other }
}

const LANGUAGE_NAMES = { en: 'English', ko: 'Korean', zh: 'Chinese' }

export function topicSummaryMessages(topic, language = 'ja') {
  const list = topic.articles
    .map((a) => `- ${a.title} — ${plainText(a.description, 300)}`)
    .join('\n')
  const content =
    language === 'ja'
      ? `以下は「${topic.description}」に関する今日のニュースです。これらをまとめて、2〜3行の日本語で要約してください。` +
        `一覧に書かれていないことは書かないでください。\n\n${list}`
      : `Below is today's news about "${topic.label}". Summarize it in 2-3 sentences in ${LANGUAGE_NAMES[language] ?? 'English'}. ` +
        `Do not add anything that is not in the list.\n\n${list}`
  return [{ role: 'user', content }]
}

// Identifies one digest: the same articles, model and language give the same key
export function digestKey(articles, modelId, language) {
  return `${modelId}|${language}|${articles.map((a) => a.id).sort().join(',')}`
}
