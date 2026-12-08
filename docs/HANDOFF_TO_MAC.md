# Mac セッションへの引継ぎ: executorch 1.0.0 と #33 画像保存（次の更新）

**作成日**: 2026-12-08（Windows セッション）

このファイルには、着手に必要な事実と決めてほしい点をまとめた。終わったら削除する。

## 目的

次のモバイル更新（1.0.19 の予定）に次の 3 つを入れる。1 と 2 はネイティブの変更なので OTA では配れず、ストアのビルドが要る。3 は JS だけの修正だが、同じビルドにまとめる。

1. **react-native-executorch を 0.11.1 から 1.0.0 に上げる**（`BRUSHUP_PLAN.md` の 2026-12-05 の節にある「次にやること」）
2. **#33 リーダーモードの画像保存**（`BRUSHUP_PLAN.md` の「### 33.」。1 枚ずつ保存と、まとめて保存）
3. **記事チャットの返答を出力言語に従わせる**（同じ節にある「次にやること」）

ビルドと提出の前には、必ずユーザーに確認する。

## Windows で確認済みの事実（executorch 1.0.0）

npm の tarball を 0.11.1 と比べて確かめた。

- **公開と中身**: 1.0.0 は 2026-12-07 に公開された。中身は ExecuTorch 1.6。
- **アプリが使う API は変わっていない**: `download`、`wrapAsync`、`llm.createLLMRunner`、`createChatPreprocessor`、`parseTokenizerConfig`。
- **peer deps は今のままで満たす**: RN 0.88、react-native-worklets 0.13.0、react-native-blob-util、background-downloader。
- **削除されたものは使っていない**:
  - `/legacy` サブパスは、TTS の import がコメントアウトされているだけ。
  - `XNNPACK_FP32` は使っていない。
- **キャッシュの保存先の計算が変わった**:
  - `src/ai/executorch/files.js` の `cachePathFor` は、ライブラリ内部（0.11.0 の `fetcher.ts`）の計算を写したもの。
  - 1.0.0 は改名された HF リポジトリについて、旧 URL（`fetcher/renamedRepos.ts` の `previousRepoUrl`）のハッシュで保存する。そのため写しのままだと保存先がずれる。
  - 1.0.0 は `getResourceCachePath(source)` を公開しているので、それに置き換える。
- **登録済みモデルの URL が変わる**:
  - 1.0.0 のモデル一覧（`models.llm.*`）は `resolve/v1.0.0` を指す。保存先が変わるので、全員がモデルを取り直す（ユーザーは了承済み）。
  - LFM3、Gemma omni、Reverb の 3 つは v0.11.1 のまま。
- **Qwen3.5（0.8B / 2B）は 1.0.0 のモデル一覧にない**:
  - `src/ai/models.js:14` で v0.11.0 の URL を直書きしている。
  - HF の `Qwen3.5-ExecuTorch` のタグは v0.9.0、v0.10.0、v0.11.0 だけで、v1.0.0 は 404 になる。
  - v0.11.0 のファイルは ExecuTorch 1.4 向けに書き出したもの。1.6 で読み込めるかは未確認。
- **JSON Schema で出力を縛れる（#1668）**:
  - `llm.compileJsonSchemaConstraints(schema, { tokenizerPath, tokenizerConfigPath })` が `{ forGeneration() }` を返す。
  - 生成のたびに `forGeneration()` を呼び、戻り値をサンプリング設定の `constraints` に入れる（`extensions/llm/sampler.ts` の `constraints?: SamplingConstraintsCallback`）。
  - tokenizer はローカルのパスを渡す。`useExecutorchLLM.js` の `download()` が返す `local.tokenizerPath` と `local.tokenizerConfigPath` が使える。
  - 生成は `generateWorklet` 内の `runner.generate(prompt, genConfig, …)` を通る。そのため `genConfig` に `constraints` を足せば届くはず。`constraints` はワークレットの中で呼ばれる関数なので、ワークレットに渡せるかは実機で確かめる。

## 手順: executorch 1.0.0

1. **バージョンを上げる**: `apps/mobile/package.json` の `"react-native-executorch": "0.11.1"` を 1.0.0 にする（`yarn workspace mobile add react-native-executorch@1.0.0`）。1.0.0 の CHANGELOG と移行ガイドに、ここに書いていない壊れる変更がないかを確かめる。
2. **保存先の計算を置き換える**: `files.js` の `cachePathFor` を `getResourceCachePath` に置き換える。呼んでいるのは `files.js:51` と `files.js:64`。ファイル冒頭のコメントも直す。
3. **古いファイルを消す**:
   - `contexts/AiContext.js:51` の `EXECUTORCH_STORE_VERSION` を 3 に上げる。
   - `migrateExecutorchStore` は古いファイルを消して `downloadedModelIds` を空にする。
   - **今の `removeLegacyModelFiles`（`files.js:78`）では v0.11 のファイルが消えない**。`<ハッシュ>_` で始まる名前（0.11 の形式）を残し、それ以外だけを消すため。
   - 1.0.0 も同じ名前の形式で保存するなら、v3 への移行では `react-native-executorch` フォルダの中を全部消せばよい。消すのは移行の 1 回だけなので、新しいファイルを巻き込むことはない。
   - 1.0.0 の保存先のフォルダ（`RNE_DIRECTORY`）が変わっていないかも確かめる。
4. **Qwen3.5 を確かめる**:
   - v0.11.0 のファイルが 1.6 で読み込めて生成できるかを、シミュレーターと実機で試す。
   - 動かない場合は、`FEEDOWN_LLM_MODELS` から外す。そのとき、選択中のユーザーは既定の LFM2.5 1.2B に戻す。
5. **JSON Schema で縛る**:
   - 対象は `useArticleAi.js` の要約とシグナル（`STRUCTURED_GENERATION_CONFIG`。`parseSummaryOutput` と `parseSignalsOutput` が読む形）。
   - スキーマは、パーサーが期待する形に合わせて書く。
   - 縛っても `jsonOutput.js` の修復と再試行は残す。保険として置いておき、効いたかどうかはログで見る。
   - 推論モデル（Qwen3 系）は `<think>` を先に出す。JSON で縛ると、思考を出せないか、空の思考になる。出力の質が落ちないかを確認する。
   - **補足**: `BRUSHUP_PLAN.md` の手順 5 は「ダイジェストも」と書いているが、それは誤り。#29 ダイジェストの話題ごとの要約（`decision/digest.js` の `topicSummaryMessages`）は 2〜3 行の素の文章で、JSON ではない。話題分け（`useTopicHighlights.js`）は llama.rn の `decide()` で動く。どちらも対象外なので、計画の該当行も直す。
6. **今の機能が壊れていないか確かめる**:
   - 取り直しの流れ（AI Settings でダウンロードし直す）
   - 要約、シグナル、記事チャット、ダイジェストの要約
   - ベンチ画面の executorch ベンチ
   - llama.rn と切り替えたとき（`runWithLlamaRn` が executorch を止めて再開する流れ）

## 手順: #33 画像保存

仕様は `BRUSHUP_PLAN.md` の「### 33.」にある。要点と、コードの入口を書く。

- **依存**: `npx expo install expo-media-library`
- **許可の文言**:
  - `app.json` の `ios.infoPlist` に `NSPhotoLibraryAddUsageDescription` を足す。iOS には追加だけの許可で頼む（`requestPermissionsAsync(true)` か、`granularPermissions` で書き込みだけを頼む）。
  - 今ある `NSPhotoLibraryUsageDescription` はアバター用の英語の文言。
  - expo-media-library の config plugin を使うなら、`savePhotosPermission` で設定する。
- **描画側**: `src/components/ArticleReader.js`
  - 本文は `RenderHtml` で描いている。`renderers` には今 `a` だけがある（147〜167 行目）。
  - `img` のカスタムレンダラーを足し、長押しで「保存」「共有」を出す。
  - リンクの中にある画像は、タップをリンクに残す。長押しだけを奪う。
  - 翻訳表示（`ArticleTranslatedView`）に画像が出るかは確認していない。出るなら同じ扱いにする。
- **まとめて保存**:
  - 記事画面のメニューに「画像をすべて保存（N 枚）」を足す。
  - URL は `article.content` の HTML から拾う。拾い方:
    - 相対 URL は記事の URL から解決する。
    - `data-src` を見る。
    - `srcset` からは一番大きいものを選ぶ。
  - 次のものは対象から外す:
    - 小さい `width`/`height`
    - SVG
    - 重複
  - 流れ: 確認 → 進み具合 → 結果（「12 枚保存、1 枚失敗」）
- **保存の流れ**:
  1. `expo-file-system` で一時フォルダにダウンロードする。
  2. `MediaLibrary.saveToLibraryAsync` で保存する。
  3. 一時ファイルを消す。
- **対象外**: アルバムは作らない。Web は対象外。
- **検証**:
  - 許可を拒否したときに案内が出ること。
  - webp と avif が iOS と Android の両方で保存できること。
  - トラッキング画像（1×1）が入らないこと。

## 手順: 記事チャットの返答を出力言語に従わせる

`BRUSHUP_PLAN.md` の 2026-12-05 の節にある「次にやること: 記事チャットの返答を出力言語に従わせる」に当たる。JS だけの修正だが、同じ更新に入れる。

- **原因**: `src/ai/prompts.js` の `buildChatMessagesForGenerate` が、システムプロンプトに出力言語を入れていない。そのため、返答の言語がモデル任せになり、質問や記事の言語に引っ張られる。
- **直し方**:
  - 要約と同じように、`getLanguageName(outputLanguage)` を使ってルールに「Answer in <言語>」を足す。
  - `useArticleAi.js` から `settings.outputLanguage` を渡す。
- **すでに設定どおりのもの（触らない）**: クイック質問、入力欄のヒント、空のときの見出し、#30 の断りの文。
- **確認する組み合わせ**: 次の 2 つを、LFM2.5 と LFM3 の両方で試す。
  - 英語の記事に日本語で質問する。
  - 日本語の記事で、出力言語を英語にする。

## 決めてほしい点

- **Qwen3.5 が 1.6 で動かない場合**: 選べるモデルから外すだけでよいか。外したモデルを選んでいたユーザーは、既定に戻す想定。
- **翻訳表示**: 翻訳表示に画像が出る場合、そこでも長押しで保存できるようにするか。
- **リリース**: 1.0.19 として出す想定。ストアの「新機能」の文言は、出す前に用意する。
