// #25 topic highlights: fixed topics the user picks (no typing). d1 2B
// answers a `noul` question per picked topic for each unread article.
// Questions are Japanese like the 2026-12-04 bench (d1 2B: 19/20 on the
// interest set); d1 is multilingual, so English articles work too.

export const MAX_HIGHLIGHT_TOPICS = 3
// d1 2B probabilities are calibrated and mostly near 0 or 1; the two bench
// misses sat at 0.56 and 0.72, so stay a little above 0.5
export const HIGHLIGHT_MIN_P = 0.6

export const HIGHLIGHT_TOPICS = [
  { key: 'ai', label: 'AI', question: 'この記事は人工知能（生成AI、機械学習、AIサービスなど）の話題ですか？' },
  { key: 'smartphones', label: 'Smartphones', question: 'この記事はスマートフォンや携帯電話の話題ですか？' },
  { key: 'pc', label: 'PC & Hardware', question: 'この記事はパソコンや CPU・GPU などのハードウェアの話題ですか？' },
  { key: 'dev', label: 'Software Dev', question: 'この記事はソフトウェア開発やプログラミングの話題ですか？' },
  { key: 'security', label: 'Security', question: 'この記事はセキュリティ（サイバー攻撃、脆弱性、詐欺など）の話題ですか？' },
  { key: 'games', label: 'Games', question: 'この記事はゲームの話題ですか？' },
  { key: 'space', label: 'Space & Science', question: 'この記事は宇宙開発や科学研究の話題ですか？' },
  { key: 'business', label: 'Business', question: 'この記事は経済や企業の経営の話題ですか？' },
  { key: 'politics', label: 'Politics', question: 'この記事は政治の話題ですか？' },
  { key: 'cars', label: 'Cars & EVs', question: 'この記事は自動車や電気自動車の話題ですか？' },
  { key: 'food', label: 'Food', question: 'この記事は料理や食べ物、飲食店の話題ですか？' },
  { key: 'entertainment', label: 'Movies & Anime', question: 'この記事は映画、アニメ、ドラマなどの話題ですか？' },
]

export function topicByKey(key) {
  return HIGHLIGHT_TOPICS.find((t) => t.key === key) ?? null
}

// Keys that still exist, at most MAX_HIGHLIGHT_TOPICS
export function activeTopicKeys(keys) {
  return (keys ?? []).filter((k) => topicByKey(k)).slice(0, MAX_HIGHLIGHT_TOPICS)
}

// What d1 reads for an article: title and the start of the description
export function topicStateOf({ title, description }) {
  const desc = (description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
  return desc ? `${title || ''}\n${desc}` : title || ''
}

// One decide() request asking every picked topic at once
export function topicQuestions(keys) {
  const questions = {}
  for (const key of keys) {
    const t = topicByKey(key)
    if (t) questions[key] = { type: 'noul', instructions: t.question }
  }
  return questions
}

// answers from decide() → { [key]: p }
export function topicScores(answers, keys) {
  const out = {}
  for (const key of keys) {
    const p = answers?.[key]?.noul
    if (Number.isFinite(p)) out[key] = p
  }
  return out
}

// Cached scores → labels of the topics the article matches
export function matchedTopicLabels(scores, keys) {
  if (!scores) return []
  return keys
    .filter((k) => scores[k] >= HIGHLIGHT_MIN_P)
    .map((k) => topicByKey(k)?.label)
    .filter(Boolean)
}
