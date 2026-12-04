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

// ---- Topics suggested by the generation model from the user's feeds ----------
// Stored in AI settings as [{ key, label }]. The key comes from the label, so a
// topic suggested again keeps its selection and its cached scores.

const MAX_SUGGESTED = 8
// Topic names, not titles: longer lines are a copied or paraphrased title
const MAX_LABEL_CHARS = 12

function hashLabel(label) {
  let h = 5381
  for (let i = 0; i < label.length; i++) h = (((h << 5) + h) ^ label.charCodeAt(i)) >>> 0
  return h.toString(36)
}

export function suggestedTopic(label) {
  return {
    key: `s_${hashLabel(label)}`,
    label,
    question: `この記事は「${label}」の話題ですか？`,
  }
}

// The model's reply → up to 8 short, distinct labels. Tolerates numbering,
// bullets, quotes and a stray preamble line.
export function parseTopicSuggestions(text) {
  const seen = new Set()
  const out = []
  const lines = (text || '').split(/\r?\n/).filter((l) => l.trim())
  // A one-line reply lists the topics with commas
  const parts = lines.length === 1 ? lines[0].split(/、|,/) : lines
  for (const raw of parts) {
    const label = raw
      .replace(/^\s*(?:[-*・•]|\d+[.)．、]|[（(]?\d+[)）])\s*/, '')
      .replace(/^[「『"'“]+|[」』"'”]+$/g, '')
      .replace(/[:：]\s*$/, '')
      .trim()
    if (!label || label.length > MAX_LABEL_CHARS) continue
    // A preamble ("以下が話題です") is not a topic
    if (/話題|トピック|分野|topics?\b|fields?\b|以下|上記|here are/i.test(label)) continue
    const norm = label.normalize('NFKC').toLowerCase()
    if (seen.has(norm)) continue
    seen.add(norm)
    out.push(label)
    if (out.length >= MAX_SUGGESTED) break
  }
  return out
}

// Prompt for the generation model (summary / chat model). Titles only: short
// enough for any model, and enough to see what the feeds are about.
export function buildTopicSuggestionMessages(titles, language = 'ja') {
  const list = titles.map((t) => `- ${t}`).join('\n')
  // Titles first and the instruction last: small models follow the end of
  // the prompt best. No example topics: they leak into the answer.
  const content =
    language === 'ja'
      ? `記事タイトルの一覧:\n${list}\n\n` +
        '上の記事を大まかな分野に分けてください。分野名だけを1行に1つずつ、最大8個書いてください。' +
        '分野名は8文字以内の短い名詞にし、3件以上の記事が当てはまる分野だけにしてください。' +
        '記事の内容は書かず、番号や説明も付けないでください。'
      : `Article titles:\n${list}\n\n` +
        'Sort the articles above into broad fields. Write only the field names, one per line, at most 8. ' +
        'Each name is a short noun (1-3 words) and covers at least 3 of the articles. ' +
        'Do not describe the articles. No numbers or explanations.'
  return [{ role: 'user', content }]
}

// ---- Lookup over the fixed and the suggested topics -------------------------

export function allTopics(suggested = []) {
  return [...HIGHLIGHT_TOPICS, ...(suggested ?? []).map((t) => suggestedTopic(t.label))]
}

export function topicByKey(key, suggested = []) {
  return allTopics(suggested).find((t) => t.key === key) ?? null
}

// Keys that still exist, at most MAX_HIGHLIGHT_TOPICS
export function activeTopicKeys(keys, suggested = []) {
  return (keys ?? []).filter((k) => topicByKey(k, suggested)).slice(0, MAX_HIGHLIGHT_TOPICS)
}

// What d1 reads for an article: title and the start of the description
export function topicStateOf({ title, description }) {
  const desc = (description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
  return desc ? `${title || ''}\n${desc}` : title || ''
}

// One decide() request asking every picked topic at once
export function topicQuestions(keys, suggested = []) {
  const questions = {}
  for (const key of keys) {
    const t = topicByKey(key, suggested)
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
export function matchedTopicLabels(scores, keys, suggested = []) {
  if (!scores) return []
  return keys
    .filter((k) => scores[k] >= HIGHLIGHT_MIN_P)
    .map((k) => topicByKey(k, suggested)?.label)
    .filter(Boolean)
}
