// #30 chat guard: before generating an answer, ask d1 2B whether the
// article contains the answer. If it clearly does not, reply with a fixed
// message instead of letting the small model make something up.
//
// Lenient on purpose: refusing a question the article does answer is the
// worse error (d1 2B had none of those on the 2026-12-04 bench), so only a
// low probability refuses.

export const GUARD_MIN_P = 0.35

const REFUSALS = {
  ja: 'この記事には、その答えは書かれていないようです。',
  en: "This article doesn't seem to answer that.",
  ko: '이 기사에는 그 답이 나와 있지 않은 것 같습니다.',
  zh: '这篇文章似乎没有提到这个问题的答案。',
}

export function guardRefusal(language) {
  return REFUSALS[language] ?? REFUSALS.en
}

// A follow-up ("それはいつ？") only makes sense with the question before it
export function guardQuestion(question, previousQuestion = null) {
  const prev = previousQuestion ? `（直前の質問: ${previousQuestion}）` : ''
  return `次の質問の答えは、この記事の本文に書かれていますか？${prev} 質問: ${question}`
}

export function guardState(articleCtx) {
  return `${articleCtx.title}\n\n${articleCtx.text}`
}

// d1 reads the whole state in one batch: size n_batch / n_ubatch to it
// (about one token per Japanese character, plus the question).
export function guardContextParams(state) {
  const need = Math.ceil(state.length * 1.1) + 512
  const size = Math.min(8192, Math.max(2048, Math.ceil(need / 1024) * 1024))
  return { n_ctx: size, n_batch: size, n_ubatch: size }
}

export function shouldRefuse(p) {
  return Number.isFinite(p) && p < GUARD_MIN_P
}
