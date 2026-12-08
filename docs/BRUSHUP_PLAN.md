# FeedOwn ブラッシュアップ計画

**作成日**: 2026-07-05
**目的**: リリース済みの FeedOwn を、信頼性・UX・コード品質の面で底上げする。各項目は独立して実装・リリース可能。実装セッションはこのドキュメントの該当項目だけ読めば着手できるように書いてある。

## 実装セッションへの前提知識

- モノレポ構成: `apps/web` (Vite+React, JSX+インラインスタイル), `apps/mobile` (Expo+RN), `functions/` (Cloudflare Pages Functions = API), `workers/` (RSS プロキシ、現在未使用), `packages/shared`。DB は Supabase PostgreSQL。
- スキーマと設計は `docs/DESIGN.md`、API 仕様は `docs/API.md` を参照。過去の機能計画（旧 `docs/FEATURE_PLAN.md`）は削除済みで、`git show 18fba3a:docs/FEATURE_PLAN.md` で読める。
- **デプロイ**: ルートから `npx wrangler pages deploy`(パス引数なし)。`wrangler.toml` の `pages_build_output_dir` が効く。パス引数を付けると `functions/` が除外されて全 API が 405 になる（既知の事故）。
- セルフホスト前提のプロダクト。SignIn/SignUp の Server URL placeholder は `feedown.pages.dev` のままにする（セルフホスターが自分の URL を入れる UX）。
- 無料枠運用が設計思想（Supabase 500MB / Cloudflare Workers 10万req/日 / KV write 1,000/日）。無料枠を食いつぶす実装は不可。
- **#27 に 27e（ホームのベル）を追加**: 通知のオン/オフを Profile の奥ではなくホーム右上で切り替えられるようにする（Ember を参考）。iPhone 13 mini の幅ではヘッダー右に余裕がないため、未読バッジを数字だけにして場所を空ける案をユーザーが選んだ（ドロップダウンを狭める案、フィルタバーに置く案は不採用）。
- **通知センター（通知履歴の画面）は作らない**: 通知は「新着記事」の 1 種類だけで、未読一覧がそのまま履歴になるため。27d のキーワード一致を見逃す問題が実際に出たら、一致記事への印か「Keyword matches」フィルタで対応する。
- モバイルは App Store / Google Play 公開済み。ネイティブ依存を追加する変更は EAS ビルド+審査が必要になるので、JS だけで済む実装を優先する。
- モバイルのオンデバイス AI(`apps/mobile/src/ai/`) は `docs/MOBILE_ON_DEVICE_AI_PLAN.md` の Phase 1〜6 まで実装済み（視点切り替え要約・信号分離・記事チャット・要約読み上げ TTS・本文翻訳 Hy-MT2 がモバイル 1.0.13 で出荷済み）。残課題は本計画の **Track F** で扱う。詳細仕様は同計画書を一次資料とする。

---

## 優先度サマリー

| # | 項目 | Track | 優先度 | 規模 | 対象 |
|---|------|-------|--------|------|------|
| 1 | 期限切れ記事のクリーンアップ ✅ | A: 信頼性 | **P1** | 小 | functions, docs |
| 2 | バックグラウンド自動更新 (Cron) ⏸ ※端末側で代替済み (1.0.15) | A: 信頼性 | **P1** | 中 | workers, functions |
| 3 | CI (GitHub Actions) ⏸ | A: 信頼性 | **P1** | 小 | .github |
| 4 | フィード取得エラーの可視化 ✅ | A: 信頼性 | **P1** | 小 | functions, web, mobile |
| 5 | Web リーダーモード ✅ | B: Web UX | P2 | 中 | web |
| 6 | 記事検索 | B: Web UX | P2 | 中 | functions, web, mobile |
| 7 | 未読件数バッジ | B: Web UX | P2 | 小 | functions, web, mobile |
| 8 | モバイル オフラインキャッシュ ✅ ※既読キュー (Phase 2) は未実装 | C: Mobile UX | P2 | 中 | mobile |
| 9 | axios 等の依存更新 | D: コード品質 | P2 | 小 | mobile |
| 10 | Web キーボードショートカット ✅ | B: Web UX | P3 | 小 | web |
| 11 | Web 巨大ページの分割 ⏸ | D: コード品質 | P3 | 中 | web |
| 12 | Redux スタック整理 | D: コード品質 | P3 | 中 | mobile |
| 13 | README / ドキュメント同期 ✅ | E: docs | P3 | 小 | docs, README |
| 14 | aiCache の 7日 TTL / eviction ✅ | F: AI | **P1** | 小 | mobile |
| 15 | バックグラウンド先回り要約 | F: AI | P2 | 大 | mobile |
| 16 | 本文読み上げ (Reader Mode TTS) | F: AI | P3 | 中 | mobile |
| 17 | 意味検索 (embedding) | F: AI | P3 | 大 | mobile |
| 18 | フィード自動発見 (サイトURLから追加) ✅ | G: 新機能 | P2 | 小 | functions, web, mobile |
| 19 | フィードのフォルダ分類 ❌ | G: 新機能 | P2 | 中 | functions, web, mobile, docs |
| 20 | キーワードミュート ❌ | G: 新機能 | P3 | 中 | functions, web, mobile, docs |
| 21 | 今日のダイジェスト画面 ⏸ | G: 新機能 | P3 | 中 | mobile |
| 22 | 重複記事のグルーピング ❌ | G: 新機能 | P3 | 小 | web, mobile |
| 23 | Web の PWA 化 ⏸ | G: 新機能 | P3 | 小 | web |
| 24 | Web AI 要約・翻訳 (Chrome Built-in AI) | G: 新機能 | P2 | 小 | web |
| 25 | 話題ハイライト（決めた話題から選ぶ、d1 2B） ✅ | F: AI | P3 | 中 | mobile |
| 26 | Expo SDK 58 + executorch + llama.rn 一括更新 ✅ | D: コード品質 | **P1** | 大 | mobile |
| 27 | 新着通知の強化（内訳・単独記事・フィード別・キーワード・ホームのベル） ✅ | C: Mobile UX | P2 | 中 | mobile |
| 28 | あとで読む（既読にしつつ Later に残す、期限 7 日） ✅ | C: Mobile UX | P2 | 小 | mobile |
| 29 | 今日のまとめボタン（直近の記事を話題ごとに数行で要約） ✅ | F: AI | P3 | 中 | mobile |
| 30 | 記事チャットの「記事に書いてある？」ガード ✅ | F: AI | P3 | 小 | mobile |
| 31 | 判定モデルの応用案（種類バッジ・同じ出来事の印ほか、未整理） | F: AI | P3 | - | mobile |
| 32 | お気に入りに近い新着の「For you」印（bge-m3 埋め込み） ✅ | F: AI | P3 | 中 | mobile |
| 33 | リーダーモードの画像保存（1 枚ずつ・まとめて） | C: Mobile UX | P2 | 小 | mobile |

凡例: ✅ = 完了・出荷済み / 🚧 = 実装済み・未出荷 / ⏸ = 見送り（下記「判断記録」参照）/ ❌ = 却下（同）

実装順の推奨: 1 → 3 → 2 → 4 → 14 (P1 を先に固める) → 以降は任意の順。ただし 15 は 14 完了が前提、21 は 15 完了が前提。

## 判断記録

進捗と「見送り（⏸）」の判断をここに残す。⏸ は**恒久却下ではなく、そのセッションでの優先度判断による保留**。再開時はこの記録を読んでから着手/再判断すること。

### 2026-12-08 セッション（1.0.19 の準備）

- **1.0.19 に入れるものを実装した**（コードのみ。シミュレーターと実機での確認はまだ）:
  - **executorch 1.0.0**: `react-native-executorch` を 1.0.0 に上げた。`files.js` の保存先の計算は `getResourceCachePath` に置き換えた。`EXECUTORCH_STORE_VERSION` を 3 に上げ、移行のときに `react-native-executorch` フォルダの中を全部消す（`removeAllModelFiles`）。LFM3（llama.rn）は GGUF の置き場所が別なので、ダウンロード済みのまま残す。
  - **Qwen3.5 を外した**（ユーザー決定: 動かないなら外すだけでよい）。1.0.0 用のファイルが無く、1.6 で動くかを確かめる手段がビルド前に無いので、確かめずに外した。選んでいた人は起動時に既定の LFM2.5 1.2B に戻る（`dropRemovedModels`）。
  - **JSON Schema の縛り**: 要約とシグナルだけ（`useArticleAi.js` の `SUMMARY_SCHEMA`・`SIGNALS_SCHEMA`）。`useExecutorchLLM` の `configure({ jsonSchema })` で受け、モデルごと・スキーマごとに 1 回だけ組み立てる。縛ると `<think>` を出せないので、Qwen3 は縛るときに思考を切る。縛った生成が失敗したら、そのモデルでは縛りをやめて縛らずに生成し直す。`jsonOutput.js` の修復と再試行は残した。llama.rn（LFM3）は縛らない。
    - Node で 1.0.0 の縛りのコードに LFM2.5 の tokenizer を読ませて確かめた: 組み立て 158 ms、1 トークンあたり平均 0.9 ms（最大 4.4 ms）。日本語の要約 JSON を最後まで通し、閉じた後は終わりのトークンしか許さない。
  - **記事チャットの出力言語**: `buildChatMessagesForGenerate` に出力言語を渡し、ルールに「Answer in <言語>, whatever the language of the article or the question」を足した。
  - **#33 画像保存**: 下の #33 を参照。
- **手順 5 の「ダイジェストも」は誤り**: #29 の話題ごとのまとめ（`decision/digest.js` の `topicSummaryMessages`）は JSON ではなく素の文章で、話題分けは `decide()` なので、JSON Schema の対象外。
- **ビルド前に確かめること**（シミュレーター、できれば 13 mini と iPhone Air）:
  - executorch: 起動時の移行（古いファイルが消えること、LFM3 が残ること）、モデルのダウンロードし直し、要約・シグナル・記事チャット・#29 のまとめ、ベンチ画面、llama.rn との切り替え。
  - 縛り: ログに `[executorch] JSON schema constraint on` が出ること。`off (failed)` が出たら、ワークレットに縛りの関数を渡せていない。
  - チャットの言語: 英語の記事に日本語で質問する、日本語の記事で出力言語を英語にする。LFM2.5 と LFM3 で。
  - #33: 下の「検証」。
- **iOS シミュレーターで確かめた**（ローカルビルド、iPhone 18 Pro、iOS 27.2）:
  - **expo-media-library は 58.0.12 に固定した**: `expo install` が入れた 58.0.14 は ExpoModulesCore 58.1 向けにプリコンパイルされていて、起動時に dyld の Symbol missing で落ちた。今の Expo 58.0.20（ExpoModulesCore 58.0.27）に合うのは 58.0.12。Expo を上げるときに一緒に上げる。
  - 起動時の移行で古いファイルが消え（`removed 3 old files`）、LFM3（llama.rn）はダウンロード済みのまま残った。Qwen3.5 は一覧から消えた。
  - 要約とシグナル（LFM3 の executorch 版）で `[executorch] JSON schema constraint on` が出て、直しなしで 1 回で読めた。ワークレットに縛りの関数を渡せている。
  - 出力言語を英語にして、日本語の記事に日本語で質問すると英語で答えた（値段も正しい）。
  - #33: 長押しのメニュー、1 枚の保存、まとめて保存（「1 image saved」のトースト）は写真に入った。許可を拒否したときの案内はシミュレーターでは試せなかった（アプリの写真の許可が自動で付き直る）。実機で確かめる。
  - ヘッダーは絵文字をやめて FontAwesome のアイコンにした。リーダーモードでは Share と画像の保存をアイコンだけにした（文字入りの 3 つでは窮屈だったため）。
- **executorch のモデルは思考を既定で切る**: LFM3 と Qwen3 のテンプレートは `enable_thinking` を既定で true にしていて、executorch 版の LFM3 は要約の前に英語で考え始めた。llama.rn の hook と同じく、指定が無ければ false にした（Qwen3 のチャットも思考しなくなる）。
- **LFM3 の llama.rn 版と executorch 版を比べた**（シミュレーター、ベンチ画面の要約、思考なし。executorch 版は開発ビルドだけに出る `lfm3_1_7b_executorch`、XNNPACK 8da4w、v0.11.1 の書き出しで 1.0.0 でも読み込めた）:

  | | llama.rn（GGUF Q4） | executorch（XNNPACK） |
  |---|---|---|
  | 読み込み | 1.7 s | 4.6 s |
  | 最初の 1 語 | 21.7 s | 3.0 s |
  | 読む速さ | 28.5 tok/s | 206.5 tok/s |
  | 書く速さ | 10.3 tok/s | 36.8 tok/s |
  | サイズ | 1.02 GB | 1.18 GB |

  - 文章の質はほぼ同じ（どちらも 3 文の指示を守らず箇条書きにした）。
  - シミュレーターの llama.rn は Metal を使えず CPU だけで動くので、速さの差は実機の差ではない。iPhone Air の実機では llama.rn 版が書く速さ 49.1 tok/s、最初の 1 語 0.5 s。
  - 実機で比べるなら、executorch 版は iOS で MLX int4 を使う（`models.llm.LFM3_1_7B.MLX_INT4`）。開発ビルドの項目を MLX に変えて、13 mini と iPhone Air で測る。
  - **13 mini（4GB）では executorch の MLX 版が読み込みで落ちた**（jetsam、アプリ 1 つあたりの上限 2,098 MB に達した）。llama.rn 版は 13 mini でも動いている。
  - **決定（2026-12-08、ユーザー）: LFM3 は llama.rn 版のままにする。** 比較用の開発ビルドの項目は消した。
  - executorch 版の利点は JSON Schema で縛れること。llama.rn 版の利点は GGUF を d1 2B などと同じ仕組みで扱えることと、今のユーザーがダウンロード済みであること。
- **executorch 1.0 の LLM が 13 mini で起動直後に落ちた → 8GB 未満は既定モデルを llama.rn で動かす**（`ce60eff`）:
  - 既定の LFM2.5 1.2B（executorch）をダウンロードすると、起動のたびに jetsam で落ちた（上限 ~2.1 GB）。同時に読み込んでいるモデルは無い。
  - シミュレーターでアプリ全体のメモリを測った（何もしないとき ~420 MB）: LFM2.5 350M 1.8 GB、Qwen3 0.6B 2.7 GB、LFM2.5 1.2B 3.0 GB。.pte の 3〜4 倍が常に載る。モデルのファイルは v0.11.1 と v1.0.0 で同じで、RNE の読み込み（mmap）も同じなので、ExecuTorch 1.6 の XNNPACK が並べ替えた重みをヒープに持つためと見ている。1.6 には重みをファイルに置く `packed_cache_path` があるが、RNE 1.0 からは設定できない。
  - 対応: 8 GB 未満では、既定モデルを同じ id のまま LiquidAI 公式の GGUF（Q4_K_M、731 MB）で動かす。JSON Schema の縛りは 8 GB 以上だけになる。RAM の制限: Qwen3 0.6B / 1.7B は 8 GB、LFM2.5 350M は 6 GB。移行のときは GGUF が実際にあるモデルだけをダウンロード済みとして残す。
  - 13 mini で GGUF 版の既定モデルが動くことを確かめた（ユーザー）。
  - iPhone Air（ストア版 1.0.18 の上に dev client を上書き）で確かめた: 移行で古い executorch のファイルが 6 個消え、executorch 版の既定モデルで `[executorch] JSON schema constraint on` が出て、要約は 1 回で読めた。
  - **LFM2.5 1.2B JP（GGUF）を試したが外した**: 13 mini で動いたが、まともな要約が出なかった（ユーザー）。
- **1.0.19 のストアの文言**（案。提出前にユーザーと決める）: 記事の画像の保存、要約の安定（JSON Schema）、チャットが出力言語で答える、Qwen3.5 の削除、全モデルのダウンロードし直しが要ること、メモリが 8 GB 未満の端末で AI が落ちないようにしたこと。

### 2026-12-05 セッション（1.0.18 を出荷）

- **1.0.18 として出荷した**: #25、#28、#29、#30、#32、汎用 LLM の LFM3 1.7B（llama.rn）、ベンチマーク画面の分割（Model Benchmark と Benchmark Lab）、llama.rn 0.13.0-rc.13 をまとめた。iOS は buildNumber 25、Android は versionCode 26。2026-12-05 に iOS・Android ともストアで公開された。
- **AI の出力言語**: #29 のまとめと #30 の断りの文は AI Settings の出力言語に従う。#25 の話題の候補は日本語なら日本語、それ以外は英語で出す（韓国語・中国語にはしない）。このままでよいと判断した。
- **残り（出荷後に実機で確かめる）**: LFM3 の `n_ctx` 8192 と d1 2B の `n_batch` 4096 が 4GB 端末に載るか、#30 の入れ替えで何秒増えるか、13 mini で 5 つのタブのラベルが切れないか。
- **iPhone Air で実測した**（ストア版の Model Benchmark）: `decide()` は実機で動き、d1 2B の判定は 1 問 179 ms・20/20 正解。LFM3 は最初の 1 語 0.5 s（LFM2.5 は 1.6 s）、書く速さ 49.1 tok/s。Gemma 4 E2B は書く速さ 29.6 tok/s。bge-m3 は CPU で 1 件 190 ms。数字の一覧は `llama-rn-post-merge-plan.md` の「iPhone Air での実測」。
- **Qiita に記事を出した**: 「スマホの小さなLLMに「判断」をさせない — llama.rn の decide() で判定と生成を分けたら、オンデバイスAIがだいぶ使えるようになった話」 https://qiita.com/votepurchase/items/acfa26b5aa3f57057429 （原稿は `docs/medium/AI_QIITA_ARTICLE_1_0_18/`）。
- **bge-m3 は CPU のまま**: GPU に載せる案は検討したが見送った（#32 に理由）。
- **次にやること: #29 のまとめ文の崩れを直す**（iPhone Air のストア版で確認）。話題分け（d1 2B）はおおむね合っているが、生成モデルのまとめ文が崩れる。
  - プロンプトの指示を書き写す: Smartphones（11 件）のまとめの最後に「(2〜3行)」が出た。
  - 前置きと日付を作る: 「2025年12月現在のニュース要約：」（年も違う）、「…今日のニュースは以下の通りです。」。
  - 指示より長い・形が違う: 11 件を 6 文ほどにまとめた。「- 」の箇条書きが記号のまま出た。
  - 記事に無いことを書く: バフェット氏の記事を「Apple への長年の投資信託継続」と言い換えた。Movies & Anime では漫画の回のタイトル「隣りの席の子の様子がおかしい」をニュースとして書いた。
  - 直し方の案: プロンプトを「2〜3 文」にし、前置き・日付・見出し・箇条書きを書かないよう指示する。出力の後処理で、末尾の「(2〜3行)」のような括弧書きと、先頭の「〜要約：」「以下の通りです」の行を削る。1 つの話題で渡す記事を最大 8 件ほどにする。LFM2.5 と LFM3 の両方で確かめる。
  - 2 件の話題（Food）は前置きも無く正確にまとまった。1 件の話題をタイトルだけにする設計は狙いどおり。
  - 話題分けの間違いも 1 件あった: カメラの α7 のハックの記事が「AI」に入った（「アプリ」「ハック」に引っ張られたと思われる）。今のところ直す対象にはしない。
- **（2026-12-08 に実装済み）次にやること: 記事チャットの返答を出力言語に従わせる**（2026-12-06 にコードで確認）。`src/ai/prompts.js` の `buildChatMessagesForGenerate` はシステムプロンプトに出力言語を入れていないため、返答の言語がモデル任せになる（質問や記事の言語に引っ張られる）。クイック質問・入力欄のヒント・空のときの見出し・#30 の断りの文は設定どおり。直し方: 要約と同じく `getLanguageName(outputLanguage)` でルールに「Answer in <言語>」を足し、`useArticleAi.js` から `settings.outputLanguage` を渡す。英語の記事に日本語で質問する場合と、日本語の記事で出力言語を英語にした場合を、LFM2.5 と LFM3 で確かめる。
- **（2026-12-08 に実装済み。2026-12-08 の節を参照）次にやること: react-native-executorch を 1.0.0 に上げる**（2026-12-08 に npm のパッケージと HF で確認。1.0.0 は 2026-12-07 公開、中身は ExecuTorch 1.6）。アプリが使う API（`download`・`wrapAsync`・`createLLMRunner`・`createChatPreprocessor`・`parseTokenizerConfig`）は 0.11.1 から変わっていない。peer deps（RN ≥0.83、worklets <0.14、blob-util、background-downloader）は今のままで満たす。上げて得をするのは JSON Schema で出力を縛る生成（#1668）で、要約・シグナル・#29 のダイジェストの JSON 崩れと直し用プロンプトの再試行が減る見込み（executorch のモデルだけ。小さいモデルほど効く）。モデルの取り直しは問題にしない。手順:
  1. `react-native-executorch` を 1.0.0 に上げる。
  2. `src/ai/executorch/files.js` の `cachePathFor`（ライブラリ内部の写し）をやめ、1.0.0 で公開された `getResourceCachePath` を使う。1.0.0 は改名された HF リポジトリを旧 URL のハッシュで保存する（`fetcher/renamedRepos.ts`）ので、写しのままだとずれる。
  3. 登録済みモデルの URL が `resolve/v1.0.0` に変わり保存先も変わるので、`EXECUTORCH_STORE_VERSION` を 3 に上げ、古いファイルを消す（全員が取り直しになる）。
  4. Qwen3.5（0.8B / 2B）: 1.0.0 のモデル一覧に入っておらず、HF の `Qwen3.5-ExecuTorch` のタグは v0.9.0・v0.10.0・v0.11.0 だけ（v1.0.0 は 404）。v0.11.0 のファイル（ExecuTorch 1.4 版）が 1.6 で動くか実機で試し、動かなければ選べるモデルから外す。
  5. 要約・シグナルの JSON 生成で、executorch のモデルには JSON Schema の縛りを使う（ダイジェストは JSON ではないので対象外）。
- **次の更新に入れる**（2026-12-08 決定）: #33 リーダーモードの画像保存。`expo-media-library` を足すのでストアのビルドが要り、executorch 1.0.0 への更新と同じビルドにまとめる。
- **次の候補**: #29 の話題分けを記事一覧の表示中に裏で済ませる（#25 と同じ仕組み）。全体チャット段階 A（8GB 以上の端末は Gemma 4 E2B、それ以外は LFM3）。Lab の「Bench-only models」の Delete で、本番が使うモデル（LFM3、d1 2B、bge-m3）のファイルまで消せてしまうので、消す前に止める。

### 2026-12-04 セッション

- **Gemma 4 E2B を LFM3 と比べた**: 2 段階のまとめも全体チャットも Gemma 4 E2B のほうが明らかに良い（話題を 1 つの文章にまとめる、AI 関係の記事を全部正しく挙げる、答えが無い質問を簡潔に断る）。ただし 3.1GB で 8GB 以上の端末向け。executorch 版（MLX）はシミュレーターで動かないので、比較は llama.rn の GGUF で行った。詳細は `llama-rn-post-merge-plan.md` の「Gemma 4 E2B と LFM3 の比較」。

- **#29 今日のまとめを作った（実装済み・未出荷）**: 記事一覧の上の「✨ Today's Digest」から開く画面。直近 30 件を d1 2B で話題に分け（`choice`、#25 の 12 話題 + スポーツ・天気と災害・健康と暮らし・文化、記事ごとに結果を保存して新しい記事だけ分ける）、2 件以上ある話題だけを生成モデル（AI Summary で選んだもの）で 2〜3 行にまとめる。1 件の話題はタイトルだけ（シミュレーターで LFM2.5 が 1 件の話題に記事と逆のことや感想を書いたため）。どの話題にも入らない記事は「Other」にタイトルだけ並べる。まとめは記事の組・モデル・出力言語が同じなら保存したものを出し、「Regenerate」で作り直す。要るもの: AI Summary のモデルと d1 2B（Article Checks）。話題分けは画面を開いたときに行う（裏で先に済ませるのは次の段階）。コード: `src/ai/decision/digest.js`、`digestStore.js`、`src/scenes/digest/Digest.js`。

- **#29 と全体チャット段階 A を検証した（作る前提）**: 2 段階のまとめ（d1 2B で話題に分け、話題ごとに生成モデルでまとめる）は LFM2.5・LFM3 とも話題ごとのまとめになり、LFM3 のほうが記事を落とさず正確。全体チャットは LFM2.5 が一覧に無いことを作った（「W 杯本大会で 4 位」）ので不可。LFM3 は「一覧には書かれていません」と断れたが答えが冗長。詳細は `llama-rn-post-merge-plan.md` の「#29 今日のまとめ（2 段階）と全体チャット段階 A の検証」。

- **#28 あとで読むを作った（実装済み・未出荷）**: 仕様どおり。記事一覧の長押しでメニュー（Read Later / Mark as Read）を出す（前は長押しで既読にするだけだった）。記事を開くと Later から外れ、詳細画面の「Keep for Later」で戻せる。仕様では「あとで読むから開いた記事」にだけ出すボタンだが、Later に入っていた記事ならどこから開いても出す（どこから開いても外れるため）。Later タブの件数バッジは付けない（2026-12-04、不要と判断）。Later の見出しに「Clear」（確認あり）を置き、まとめて空にできる（記事は既読のまま）。保存は端末ローカル（AsyncStorage、ユーザーごと、記事の表示用の情報も一緒に持つ）で、サインアウトで消す。期限は記事の `expiresAt`（無ければ取得から 7 日）。Maestro: `apps/mobile/.maestro/read_later.yaml`。13 mini での 5 つのタブのラベルの切れは実機で確認する。

- **#25・#30 を d1 2B で作った（実装済み・未出荷）**: #25 はアプリ内で文字を入力したくないので、自然文のルールではなく、決めた 12 の話題から最大 3 つをタップで選ぶ形にした。#30 は質問のたびに d1 2B と executorch を入れ替えて数秒遅くなるので、AI Settings の設定（既定オフ）にした。どちらも記事チップと同じ場所に結果を出す。
- **AI のモデルを 3 種にまとめる方針**: 文章生成（LFM3 1.7B）、翻訳（Hy-MT2）、判定（d1 2B）の 3 つで AI の機能をまかなう。executorch を外して llama.rn に一本化する案も出したが、**executorch は残す**と決めた（2026-12-04）。代わりに priveat（`kiyohken2000/priveat` の `useLlamaRnLLM` / `LLMProvider`）と同じ形で、両方を同じように扱えるようにした: `useLlamaRnLLM` は executorch のフックと同じ形（`isReady` / `isGenerating` / `response` / `configure` / `generate` / `interrupt`）を返し、AiContext は選んだモデルの `engine` に応じて片方だけ読み込んで `llm` として渡す。LFM3 1.7B は AI Settings のモデル一覧から LFM2.5 と同じように選べ、要約・シグナル・チャット・翻訳（Hy-MT2 が無いとき）のコードは変えずに動く（シミュレーターで要約を確認）。判定・翻訳・埋め込みの専用モデルは従来どおり `runWithLlamaRn` で必要なときだけ読み込む。#32 の埋め込み（bge-m3）は 3 種に入らないので、「For you」専用の追加ダウンロードとして残すのを勧めた（未決定）。

- **#32 お気に入りに近い新着の印を作る（実装済み・未出荷）**: Mac のシミュレーター検証（`llama-rn-post-merge-plan.md` フェーズ G）でフィクスチャの上位 5 件がすべて正解だったので作った。あわせて、汎用 LLM は LFM3 1.7B、#25・#30 の判定は d1 2B（`decide()`）、llama.rn は 0.13.0-rc.13 で出すと決めた。

- **#29〜#31 を追加（Mac の検証待ち）**: 全体チャットは、小さいモデルが複数記事をまたぐと作り話をしやすいので後回し。代わりに質問を固定した「今日のまとめ」（#29）から始め、使われたら質問を続けられるようにして全体チャットへ広げる。判定モデル（`decide()`）の使い道として、記事チャットのガード（#30）を最優先にし、ほかの案は #31 にまとめた。
- **#28 あとで読むを追加（未着手）**: お気に入りでは代用しない（期限切れでも残るため）。開いたら外し、詳細画面の「まだ残す」で戻せる。一覧はホームのフィルタではなく、ボトムタブ（Home の右隣、件数バッジ付き）にする。保存は端末ローカルから始める。

### 2026-11-30 セッション

- **全体チャットを検討（未着手）**: 記事ごとのチャットとは別に、直近の記事をもとに答えるチャットを検討した。段階 A は直近の記事のタイトルと概要を渡す。B は選んだ記事の本文を渡す。C は #17 で関係する記事を選ぶ。実装するかは保留。先に LFM3-1.7B が使えるかを Mac で確かめる（引継ぎ書 `docs/HANDOFF_TO_MAC.md`、2026-12-05 に削除。結果は `llama-rn-post-merge-plan.md` のフェーズ G）。LFM3 は llama.rn 0.13.0-rc.12（同梱の llama.cpp は b12445）で対応しており、rc.8 と executorch 0.11.1 では動かない。
- **ウェブ検索は入れない**: LLM がウェブを検索する機能は見送った。検索 API（Brave、Tavily など）には API キーと利用量に応じた費用がかかり、「AI は端末内で完結する」という方針から外れる。端末内の小さいモデルでは、検索結果をまとめた答えの質も安定しない。汎用チャット（記事を渡さないもの）も同じ理由で入れない。

### 2026-11-24 セッション（一括実装、1.0.17）

- **完了・出荷**: #4、#8（読み取りキャッシュとバックグラウンド先読み）、#14、#18、#27 の残り、新規の D（キーワード強調）をまとめて実装し、モバイル 1.0.17 として出荷した。サーバーと Web は 2026-11-24 に本番デプロイ済み。#27 は 1.0.16 で出荷済みだったが、✅ を付け忘れていたのでここで付けた。
- **D キーワード強調（新規）**: 1.0.16 のキーワード通知（27d）のキーワードを、Home の記事一覧にも使う。一致した記事は、タイトル中の一致した部分に蛍光ペン風の背景を付け、メタ行にチップを出す。照合は NFKC 正規化と大文字小文字の無視。記事を隠さないので、#20 の却下理由には当たらない。最初は記事カードに帯も付けたが、チップとタイトルの印で足りるので外した（c41d9a9）。対象はモバイルだけ。キーワードは端末ローカルで、Web と同期しない（主な用途はモバイルの通知で、Web での使い道は強調表示しかないため）。
- **#8 の範囲**: オフライン時の既読キュー（Phase 2）は作っていない。オフラインで既読にすると、いまも失敗してトーストが出る。
- **この回に入れなかったもの**: キーワードの Web 同期、「Keyword」フィルタ、更新が止まったフィードの通知。
- **ついでの修正**: フィードのアイコンを、フィードの URL のホストではなく、サイトから取るようにした（380478b）。テスト用アカウントの 3 件制限の統合テストが、メールアドレスの形式違いで前から失敗していたので直した（d518610）。

### 2026-11-22 セッション

- **#26 完了**: 1.0.14（iOS build 20 / Android versionCode 15）として Mac の `eas build --local` でビルドし、リリース済み。executorch は 0.11.1、llama.rn は rc.8 のまま（理由は #25 末尾）。
- **計画外で出荷**: バックグラウンド更新と新着記事のローカル通知（モバイル 1.0.15）。`expo-background-task`（OS がスケジュール、最短 15 分）で `POST /api/refresh` を叩き、新着がしきい値（1/5/10/20/50 件）に達したら 1 通だけ通知する。デフォルトはオフ。#2（サーバー側 Cron）の「アプリを開く前に最新にしておく」という目的は端末側で概ね満たしたため、#2 は ⏸ のまま。Web やアプリ未使用時も更新したい要望が出たら再検討する。`b1fb651`〜`3581ea1`。
- **通知のブラッシュアップ案を採用**: 「通知の中身」系の 4 案を #27 に、「バックグラウンド実行での記事一覧の先読み」を #8 に追記した。新着のタイトルは refresh のレスポンスに足すのではなく、端末が記事一覧を取って `fetchedAt` で特定する（古いセルフホストサーバーでも動き、#8 の先読みと同じリクエストで済むため）。キーワード通知は記事を隠さず注意を引くだけなので、#20 の却下理由（隠す機能は思想に合わない）には当たらない。不採用・未決: おやすみ時間、ダイジェスト通知、最短間隔、アイコンバッジ、通知アクション、iOS passive、認証切れ通知（いずれも却下ではなく今回は選ばなかっただけ）。通知本文へのオンデバイス AI 要約は、バックグラウンドの実行時間ではモデルを読み込めないため不可。

### 2026-07-05 セッション

- **完了・出荷**: #1（期限切れ記事クリーンアップ、本番デプロイ済）、#5（Web リーダーモード、同）、#10（Web キーボードショートカット、同）、#13（README/docs 同期、docsのみ）。
- **見送り（⏸）** — いずれも「モバイル変更なしで完結できる web/functions/docs 系」の中からユーザーが今回の作業対象を絞った結果。技術的な却下理由ではなく着手範囲の優先度判断:
  - **#2 バックグラウンド自動更新**: P1 だが規模「中」で新規 Worker + Cron + `CRON_SECRET` 認証が必要。今回は小〜中の即効性ある項目を優先し保留。次に信頼性を固めるなら最有力。
  - **#3 CI (GitHub Actions)**: 保留。着手は容易だが、現状 `eslint .` に既存エラー（未使用変数など）が複数あり、CI を緑にするには先にそれらの lint 修正が要る点に留意。
  - **#11 Web 巨大ページの分割**: 純リファクタで即時のユーザー価値が薄いため保留。#5/#10 で `DashboardPage.jsx` を触った直後なので、再開時はコンフリクトに注意。
  - **#23 Web PWA 化**: P3・付加価値枠として保留。
- 上記のうち #3 は「recommended 実装順」で本来 1 の次だが、今回はユーザー判断で飛ばした。順序はあくまで推奨。

### 2026-10-28 セッション（executorch 0.11.0 / llama.rn 0.13.0-rc の内容確認）

- 0.11.0 が 2026-10-27 にリリース。**「いずれ更新する。今はしない」**と判断し、調査結果のみドキュメント化（MOBILE_ON_DEVICE_AI_PLAN.md「保留中の検討事項 › react-native-executorch 0.11.0」）。
- 最大の収穫: PR #1508 で LLM 生成ループが TypeScript 化され、`Tensor.getData()` で logits を JS から直読できるようになった。**#25 の SemIf 方式が executorch 上で実装可能になり**、「executorch は logprobs を出せない」という機能7 の前提が無効化された。`sample()` の `constraints.allowedTokens` による constrained decoding、`seed` 指定、llama.cpp 準拠サンプラーも入った。
- FeedOwn 向けのその他: Kokoro に word timestamps（読み上げハイライト用、ただし**日本語音声はまだ無い**）、`createVectorStore` + ColBERT（将来拡張「意味検索」の基盤）、公式ドキュメントにデバイス別レイテンシ/メモリ実測表。
- 移行コスト: `legacy` サブパス経由なら現状維持で上げられる。bf16/fp16 の XNNPACK LLM variant 削除あり（使用中モデルは量子化版なので直撃せず）。EAS ビルド必須。
- 続けて **llama.rn の更新状況も確認**。安定版は 0.12.9（2026-08-04）止まりで、npm `latest` は RC の 0.13.0-rc.8（2026-10-22）。Issue #401 の 3 修正は rc.5 以降に入っており npm で入手可能（compare で祖先関係を確認）。
- **次にやること（ユーザー決定）**: `react-native-executorch` / `llama.rn` / **Expo SDK 58** の 3 つを**まとめて 1 回のビルドで上げる**。時期は未定（「そのうちまとめて行おう」）。調べた結果 3 つは `react-native-worklets` のバージョンレンジと RN 0.88 互換で**相互に必須**の関係にあり分割できない → **#26** として記録。
- **さらに大きい発見**: PR #408（rc.7）/ #412（rc.8）で `context.decide()` =「typed decision models (System One)」が追加され、**#25 で手書きしていた SemIf 方式がライブラリ機能になった**。`openjev`/`jev` readout 実装済み、1 回答 1 forward・生成トークンゼロ・キャリブレーション済み確率。対応モデルの **LiquidAI d1-omni-600M** が使えればモデル DL のコスト前提が変わる。ただし **iOS 実機は上流未検証**で RC 系列。→ #25 のランタイム選択を 3 択として記録し、どれも未着手のまま保留。

### 2026-09-21 セッション（SemIf 方式の実機検証）

- **#25 自然言語ハイライトルール**: Ember セッションからの引継ぎで llama.rn 上の SemIf 方式 (1 トークン生成 + ラベル確率) を iPhone 13 mini で実測。Qwen3.5 2B が 10/12・530 ms/件で唯一使える水準。**「まだ実装しない、計画だけ残す」** — 仕様は MOBILE_ON_DEVICE_AI_PLAN.md 機能7。#20 却下理由 (隠す機能は思想に合わない) を踏まえ、隠す用途は含めない。着手条件は FeedOwn 用フィクスチャでの精度確認。
- 副産物として llama.rn の 3 バグを Issue #401 で報告 (logit_bias クラッシュ / completion_probabilities 蓄積 / n_probs が post-sampling)。Benchmark 画面に `judge` kind と Qwen3.5 2B/0.8B・対照 2 モデルの bench-only DL を追加済み (本番 UI には出ない)。

### 2026-07-07 セッション（新機能案の棚卸し）

Track G 全項目 + セッション内で出た新規4案をひとつずつ検討した。前提として今回明言された方針: **自前モバイルアプリを使ってもらいたい**（サードパーティクライアントへの誘導は望まない）。

**採用**:
- **#18 フィード自動発見**: 採用・Track G 内で最優先。補足: `<link href>` は相対 URL が多いので `new URL(href, pageUrl)` で解決すること。
- **#24 Web AI 要約・翻訳（Chrome Built-in AI）**: 新規採用（詳細は Track G の #24 節）。WebLLM/WebGPU による全ブラウザ対応（Phase B）は却下ではなく様子見 — Phase A の利用状況を見てから。

**却下（❌・恒久判断。再提案時はここを読んでから）**:
- **#19 フォルダ分類**: ユーザー自身が15年の RSS 利用でフォルダを使ったことがなく必要性を感じない。OPML 移行時の構造保持という価値は認識した上での判断。
- **#20 キーワードミュート**: ノイズ含めてタイトルには目を通したい読み方なので、隠す機能は思想に合わない。
- **#22 重複記事のグルーピング**: 厳密一致で捕まる重複は狭く、キーボードフォーカス・既読状態などダッシュボード描画に分岐が増える割に効果薄。類似度ベースは #17 をやる日が来たらそこで再検討。
- **GReader/Fever API 互換レイヤー**（新案）: NetNewsWire 等から使えるようになるが、自前アプリ誘導方針と真っ向から衝突するため却下。実装・検証コストも4案中最重量だった。
- **後で読む（Read Later）/ 本文アーカイブ**（新案）: Favorites との差別化が UX 上困難。「未読スターをキュー扱いする」運用で足りる。本文自動保存（Pocket 式）への昇格案も却下。
- **Podcast / YouTube フィード対応**（新案）: 専用クライアントに勝てない。Podcast は background audio の App Store 審査リスク（2.5.4 リジェクトの経緯）と7日削除仕様との相性も最悪。

**保留（⏸）**:
- **#21 ダイジェスト画面**: 単独判断不能。前提の #15（先回り要約・大）の採否を決めるときに「#15+#21 セット」として再判断する。
- **#23 PWA 化**: 保留継続。スマホへのインストール導線はアプリ誘導方針と軽く逆行するため、優先度は前回よりさらに低い扱い。

---

## Track A: 信頼性・運用

### 1. 期限切れ記事のクリーンアップ 【P1・小】

**問題**: `articles` テーブルは `expires_at`(取得から7日) を持ち、読み取り時に `.gt('expires_at', now)` でフィルタしているだけ（`functions/api/articles/index.ts:80`）。**期限切れ行を DELETE する処理がコードベースのどこにも存在しない**。記事は無限に蓄積し、Supabase 無料枠 500MB をいずれ圧迫する。

**実装方針**（両方やる）:

1. **`/api/refresh` に便乗削除**: `functions/api/refresh.ts` のリフレッシュ処理の最初か最後に、そのユーザーの期限切れ記事を削除する。
   ```ts
   await supabase.from('articles')
     .delete()
     .eq('user_id', userId)
     .lt('expires_at', new Date().toISOString());
   ```
   `read_articles` の孤児行（削除された記事の既読レコード）も削除できるとなお良いが、`read_articles.article_id` に FK が無いので JOIN 削除が必要。RPC(ストアド関数)を1本追加して `docs/SUPABASE_SETUP.md` に SQL を追記するのが素直。難しければ Phase 2 でよい。
2. **セルフホスター向けに pg_cron を文書化**: `docs/SUPABASE_SETUP.md` に pg_cron で日次 `DELETE FROM articles WHERE expires_at < NOW()` を仕込む手順を追記（Supabase は pg_cron 拡張をサポート）。

**検証**: ローカルで期限切れレコードを作り、`/api/refresh` 呼び出し後に消えていること。既存テスト `functions/test/api.spec.ts` にケース追加。

### 2. バックグラウンド自動更新 (Cron Trigger) 【P1・中】

> **2026-11-22**: モバイルは 1.0.15 で端末側のバックグラウンド更新（`expo-background-task`）を出荷済み。本項目のサーバー側 Cron は保留のまま（判断記録 2026-11-22 参照）。

**問題**: ユーザーが手動リフレッシュしない限りフィードが更新されない。アプリを開いてから待たされる。

**既存計画あり**: 旧 `docs/FEATURE_PLAN.md`（`git show 18fba3a:docs/FEATURE_PLAN.md`）の「4. バックグラウンド自動更新」に方法A(専用 Cron Worker)/方法B(GitHub Actions) の詳細計画が既にある。**方法A（Cloudflare Worker + Cron Trigger、6時間ごと）を採用**する。

**補足方針**:
- 新規 Worker `workers/cron-refresh/` を作る。Pages Functions は Cron 非対応。
- Worker から `POST /api/cron/refresh`（新規、`CRON_SECRET` Bearer 認証）を叩く形にすると、リフレッシュロジックを `functions/api/refresh.ts` と共有しやすい。全ユーザーを一括処理し、Supabase 同時接続 60 を超えないよう直列〜小バッチ（例: 5ユーザーずつ `Promise.allSettled`）で回す。
- 直近コミット `39b9220` で `/api/refresh` にレート制限が入っている。cron 経路がこのレート制限に食われない/悪用されないことを確認する。
- #1 のクリーンアップをこの cron に組み込むと一石二鳥。
- セルフホスターも同じ構成を再現できるよう `docs/SETUP.md` にデプロイ手順（`wrangler deploy` + secrets 設定）を追記。

**検証**: `wrangler dev --test-scheduled` で scheduled イベントを発火し、記事が更新されること。誤った `CRON_SECRET` で 401 になること。

### 3. CI (GitHub Actions) 【P1・小】

**問題**: `.github/workflows` が存在しない。lint もテストも手元頼み。

**実装方針**: `.github/workflows/ci.yml` を新規作成。push / PR で:
- `yarn install --frozen-lockfile`
- `yarn workspace web lint` と `yarn workspace web build`
- `cd functions && npm test`（Vitest）
- `cd workers && npm test`（Vitest + vitest-pool-workers）
- Playwright E2E はライブ環境依存なので CI には入れない（または手動トリガーの別 workflow）。
- mobile は `jest --passWithNoTests` なので当面 lint のみで可。

**検証**: PR を切って CI が緑になること。わざと lint エラーを入れて赤になること。

### 4. フィード取得エラーの可視化 【P1・小】

**問題**: `feeds` テーブルに `error_count` / `last_success_at` があるが、UI でユーザーに見せていない。死んだフィードに気づけない。

**実装方針**:
- `functions/api/refresh.ts` が取得失敗時に `error_count` をインクリメントし成功時に 0 リセットしていることを確認（していなければ実装）。
- `GET /api/feeds` のレスポンスに `errorCount` / `lastSuccessAt` を含める。
- Web `apps/web/src/pages/FeedsPage.jsx`: `error_count >= 3` のフィードに警告バッジ（⚠ + 「最終成功: n日前」ツールチップ）。
- Mobile `apps/mobile/src/scenes/read/Read.js`: 同様のバッジ。
- 直近で `POST /api/feeds` に URL バリデーション（HTML 拒否・item なし拒否, commit `5c6119a`/`aed0b06`）が入った。追加時は弾けるが、追加後に死んだフィードはこの項目でしか気づけない。

**検証**: 存在しない URL のフィードを DB に直接作り、リフレッシュ後に UI にバッジが出ること。

---

## Track B: Web UX

### 5. Web リーダーモード 【P2・中】

**問題**: 記事本文抽出 API `functions/api/article-content.ts`（linkedom + @mozilla/readability）は**モバイル専用**で、Web からは一切使われていない（`apps/web/src` に参照なし）。Web ユーザーは元サイトに飛ぶしかない。

**実装方針**:
- `apps/web/src/components/ArticleModal.jsx` に「Reader Mode」ボタンを追加。押下で `/api/article-content?url=...` を呼び、抽出 HTML をモーダル内に表示。
- サニタイズ必須: API が返す HTML をそのまま `dangerouslySetInnerHTML` に入れない。`DOMPurify` を `apps/web` に追加して通す。
- ダークモード対応（既存の ThemeContext/スタイル慣行に合わせる）。
- ローディング/抽出失敗時のフォールバック表示（「元記事を開く」誘導）。

**検証**: 数種類のサイト（日本語ニュース、英語ブログ、画像多め）で表示確認。script タグ入り HTML が無害化されること。

### 6. 記事検索 【P2・中】

**問題**: 記事はタイトル/概要を持つのに検索手段がない。7日分の記事でも量が多いユーザーには不便。

**実装方針**:
- API: `GET /api/articles` に `q` パラメータを追加。`functions/api/articles/index.ts` で `.or('title.ilike.%q%,description.ilike.%q%')` を追加（Supabase クエリビルダーの `or` + `ilike`。`q` のエスケープに注意: `%` `,` `(` `)` を除去またはエスケープ）。7日 TTL でデータ量が小さいので ilike で十分、全文検索インデックスは不要。
- Web: `DashboardPage.jsx` のヘッダーに検索ボックス（デバウンス 300ms、クリアボタン付き）。既存の `feedId` フィルタと併用可能に。
- Mobile: `Home.js` ヘッダーに検索アイコン → 検索バー展開。`FeedsContext.fetchArticles` に `q` を渡す。
- `docs/API.md` にパラメータ追記。

**検証**: 日本語・英語キーワードでヒットすること。`%` や `'` を含む入力でエラーにならないこと。

### 7. 未読件数バッジ 【P2・小】

**問題**: 未読が何件あるか、どのフィードに未読が溜まっているか分からない。

**実装方針**:
- API: `GET /api/feeds` のレスポンスに `unreadCount` を追加。Supabase RPC（1本の SQL: articles LEFT JOIN read_articles を feed_id で GROUP BY）にして N+1 を避ける。RPC の SQL は `docs/SUPABASE_SETUP.md` に追記。
- Web: フィード選択ドロップダウンとフィード管理ページに件数表示。全体未読数をタブタイトル（`document.title = '(12) FeedOwn'`）にも反映。
- Mobile: フィードドロップダウンの各行に件数表示。
- パフォーマンス注意: 記事一覧取得のたびに数えない。フィード一覧取得時のみ。

**検証**: 記事を既読にすると件数が減ること。フィード削除時に整合すること。

### 10. Web キーボードショートカット 【P3・小】

j/k: 記事移動、Enter/o: 詳細を開く、m: 既読トグル、s: お気に入り、r: リフレッシュ、/: 検索フォーカス。`DashboardPage.jsx` に `useEffect` で keydown リスナー（input フォーカス中は無効）。`?` でショートカット一覧モーダル。RSS リーダーの古参ユーザー（このプロダクトのターゲット）には定番機能。

---

## Track C: Mobile UX

### 8. モバイル オフラインキャッシュ 【P2・中】

**問題**: 旧 `docs/PROGRESS.md` の「将来の機能追加」に残っている未実装項目。電波のない環境で記事一覧すら見られない。

**実装方針**:
- 最後に取得した記事一覧（50〜100件）を AsyncStorage にキャッシュ。`FeedsContext.js` の `fetchArticles` 成功時に保存、起動時にネットワーク失敗したらキャッシュから復元し「オフライン表示」バナーを出す。
- `expo-network`（導入済み）で接続状態を判定。
- 既読操作はオフライン時キューに積み、復帰時に `batch-read` へ flush（規模が膨らむならこのキューは Phase 2 に切り出してよい。まず読み取りキャッシュだけで価値がある）。
- リーダーモード本文のキャッシュは対象外（サイズが読めないため）。
- 新規ネイティブ依存なし（AsyncStorage 既存）なので OTA/JS 更新のみで出せる。

**バックグラウンド先読み（2026-11-22 追加）**: 1.0.15 のバックグラウンド更新（`apps/mobile/src/utils/backgroundRefresh.js` の `check()`）で `newArticles > 0` のとき、続けて記事一覧の 1 ページ目を取得し、上記と同じキャッシュキーに保存する。この取得は #27 が新着の特定に使うものと同じリクエストで、#27 が先に入っていればそれに保存処理を足すだけ。アプリを開いた瞬間にキャッシュから描画し、裏で通常取得して差し替える。
- 先に本体（読み取りキャッシュ）を作り、そのあとでバックグラウンドから呼ぶ。キャッシュの読み書きは React 外から使える関数にする（バックグラウンド実行時は Context もマウントされていない）。
- iOS のバックグラウンド実行は約 30 秒で打ち切られる。refresh で時間を使い切っていたら（例: 開始から 15 秒超）先読みは飛ばす。
- `GET /api/articles` は 30 秒レート制限（`functions/_middleware.ts`、POST /api/refresh のみ）の対象外。
- Recent Runs のログに先読みの成否（`prefetched: true` / 件数）を残す。

**検証**: 機内モードで起動し、直前の記事一覧が表示されること。復帰後に通常動作へ戻ること。先読み: バックグラウンド実行後に機内モードで開き、その実行で取れた新着が一覧に出ていること。

### 27. 新着通知の強化 【P2・中】

**背景**: 1.0.15 の通知は「FeedOwn / N new articles」だけで、何が来たのか開かないと分からない。原因は `POST /api/refresh` が件数（`stats.newArticles`）しか返さないこと。

**方針: サーバーは変えず、端末側で新着を特定する**（2026-11-22 決定）:
- バックグラウンド実行で `newArticles > 0` のとき、続けて `GET /api/articles?unreadOnly=true&limit=100` を取り、`fetchedAt` が今回の実行開始時刻以降の記事を「今回の新着」とする。レスポンスには `title` / `feedId` / `feedTitle` / `fetchedAt` が含まれている（`functions/api/articles/index.ts`）。
- **この取得は #8 の先読みと同じリクエスト**。1 回取って、通知の材料とキャッシュ保存の両方に使う。取得と新着抽出は `backgroundRefresh.js` 内の関数にし、#8 が未実装でも #27 単独で動くようにする（キャッシュ保存は #8 実装時に足す）。
- 古いセルフホストサーバーでもそのまま動き、互換分岐とサーバーデプロイが要らない。
- **既知の取りこぼし**: 一覧は `published_at` 降順で最大 100 件なので、公開日の古い記事が新着として入ると範囲外になりうる。合計件数は常に refresh の `newArticles` を正とし、ずれるのは内訳・タイトル・キーワード照合だけ。見つかった件数が `newArticles` より少なければ、内訳に「ほか N」を出す。実害が出たら、サーバーの `storeArticles()`（`functions/api/refresh.ts`、挿入する記事を手元に持っている）から `stats.newItems` を返す案を足す。
- 取得に失敗した・時間切れ（iOS は約 30 秒で打ち切り。開始から 15 秒超なら取得を飛ばす）のときは、今の「N new articles」にフォールバックする。

**共通の前提**:
- **設定は端末ローカル（AsyncStorage）**: バックグラウンド実行時は Redux / Context が無く、既存の設定も `@feedown_bg_refresh_settings` に置いている。通知の好みは端末ごとでよいので DB スキーマは変えない。
- 状態（`@feedown_bg_refresh_state`）に、最後にアプリを開いてからの `items`（最新 20 件）と `byFeed`（フィード別件数）を足す。`consumeBackgroundNewArticles()` で一緒にクリアする。
- 新規ネイティブ依存なし。通知の文言は英語のまま（2026-11-22 決定）。

**27a. 内訳とタイトル**: 本文を「TechCrunch 5 · Hacker News 3」＋最新タイトル 1〜2 本にする。フィードが多いときは上位 3 つ＋「ほか N」。タイトル行は `FeedOwn — N new articles`。

**27b. 1 件だけのときはその記事**: 未通知分が 1 件で `items` があるなら、タイトル＝フィード名、本文＝記事タイトル、`data.articleId` を付ける。タップで記事詳細へ（`apps/mobile/src/routes/navigation/Navigation.js` の通知応答ハンドラを拡張）。記事が一覧に未ロードの場合の取得方法は要確認（単体取得 API があるか）。無ければ一覧を再取得してから id で探す。

**27c. フィードごとの通知オン/オフ**: 設定画面（Background Refresh）にフィード一覧とスイッチ。デフォルトは全部オン、オフにしたフィードの id だけ保存する。オフのフィードの新着も `unseen`（一覧リロード用）には数えるが、`pending`（しきい値判定）と通知本文からは除く。除く件数は端末側で特定できた分だけ（`newArticles` − オフのフィードで見つかった件数）。

**27d. キーワード通知**: タイトルに登録キーワードを含む新着があれば、しきい値に関係なく即通知する（通常の件数通知とは別の identifier、例 `feedown-keyword`。これも 1 通を上書き）。照合は NFKC 正規化＋大文字小文字無視（全角/半角の揺れ対策）。27c でオフにしたフィードはキーワードに一致しても通知しない（2026-11-22 決定）。#20 とは逆向きで記事を隠さないので思想に合う。将来 #25（自然言語ハイライト）の判定結果を同じ通知経路に流せる。

**27e. ホーム右上のベル**（2026-11-22 追加）: 通知のオン/オフをホームで切り替えられるようにする。
- **置き場所**: `apps/mobile/src/scenes/home/Home.js` のヘッダー右端（`headerRight` の最後）。13 mini（375pt）では今のヘッダーに約 30pt しか余りがないため、未読バッジを短くして場所を空ける: 「123 unread」→「123」、「All read」→「✓」。色分け（未読あり=primary、全既読=緑）はそのまま。数字は見積もりなので、最終的な幅は実機で調整する。
- **切り替える対象**: 全体の通知（`settings.notify`）だけ。フィードごとのオン/オフ（27c）は設定画面に置き、ベルには載せない。
- **表示**: 通知が届く状態ならベル、届かない状態なら斜線入りのベル。届かない状態は `notify` オフに加えて、バックグラウンド更新（`enabled`）オフ、OS の通知許可なしも含む。
- **タップ**: `notify` を切り替えてトースト（「Notifications on」/「Notifications off」）。`enabled` がオフのときは、オンにするか確認してから両方オンにする。OS の許可がなければ許可を求め、拒否済みなら OS の設定を開く案内を出す。
- **長押し**: Background Refresh 設定画面を開く。
- 設定画面とベルの状態がずれないよう、どちらも同じ AsyncStorage の設定を読み、画面に戻ったときに読み直す。

**実装順**: 新着の取得・抽出 → 27a → 27b → 27c → 27d → 27e。27a〜27e を全部作ってから 1.0.16 としてストア提出する（2026-11-22 決定、OTA にはしない）。

**検証**: Settings の Check Now / Test Notification で確認できる範囲を広げる（Check Now は実データで 27a〜27d の文面を出す）。一覧の取得を失敗させて従来の文面になること。27b のタップで該当記事が開くこと（アプリ終了状態からも）。27e: ベルの表示が設定画面と一致すること、OS の通知許可を切った状態で斜線になること、13 mini でヘッダーがはみ出さないこと。

### 28. あとで読む ✅ 【P2・小・1.0.18 で出荷】

**背景**（2026-12-04）: 「今は読む時間がないが、ホームでは既読にしておきたい。読んでいないのでお気に入りではない。読み終わったら流れていってよい」記事の置き場が無い。お気に入りで代用すると、期限（7 日）を過ぎても消えずに残り、外し忘れると本当に残したい記事が埋もれる。

**仕様**:
- **付けたとき**: その記事を既読にする（未読件数と Unread フィルタから消える）。
- **一覧**: ボトムタブに `Later` を足す（2026-12-04 決定）。並びは Home / Later / Favorites / Feeds / Settings の 5 つ（`apps/mobile/src/routes/navigation/tabs/Tabs.js`）。アイコンは `clock-o` か `bookmark-o`。タブに件数バッジを出す。各カードに残り日数（「あと 2 日」）を出す。ホームのフィルタには足さない（重複するうえ、13 mini ではフィルタ行に余裕がない）。
- **外れるとき**: 記事詳細を開いたら自動で外す。
- **「まだ残す」ボタン**: 開いたが途中でやめた記事用。あとで読むから開いた記事の詳細画面に出し、押すと印を付け直す（2026-12-04 決定、必須）。
- **期限**: 普通の記事と同じ 7 日（`functions/api/refresh.ts` の `expires_at`）で消える。延長はしない。
- **操作**: 記事カードの長押し（またはスワイプ）と、記事詳細のメニューから付ける。

**保存先**: まずは端末ローカル（AsyncStorage に記事 ID を持つだけ）。サーバーも DB も変えない。期限切れで一覧から消えた ID は、表示時に捨てる。Web でも欲しくなったら、サーバー側の既読と同じ表にフラグを足して同期する（Web の UI 対応も要る）。

**検証**: 付けると未読件数が減り Later タブに出て、バッジの件数が増えること。開くと Later から消え、「まだ残す」で戻ること。期限切れの記事が Later から消えること。アプリを再起動しても印が残ること。13 mini で 5 つのタブのラベルが切れないこと。

### 33. リーダーモードの画像保存（1 枚ずつ・まとめて）【P2・小・次の更新に入れる】

**実装済み（2026-12-08、実機確認待ち）**:
- `src/utils/articleImages.js`: URL の拾い方、ダウンロード、保存、長押しメニュー（iOS は ActionSheet、Android は Alert）。
- SDK 58 の `expo-media-library` は新しい API になっている。`saveToLibraryAsync` は本体から呼ぶと例外になるので、`Asset.create(fileUri)` を使う。
- 許可は追加だけ（`requestPermissionsAsync(true)`）。
- 本文（`ArticleReader.js`）: `img` のレンダラーで長押しを取る。リンクの中の画像は、タップをそのリンクに渡す（`Pressable` がタップを奪うため）。
- 翻訳表示（`ArticleTranslatedView`）: 同じく長押しで保存・共有できる（ユーザー決定）。
- まとめて保存: 記事画面のメニューは無いので、リーダーモードのヘッダーに「⬇ Images (N)」を出した。確認 → 「3/12」の進み具合 → 結果のトースト。
- 共有: iOS は画像そのもの、Android は `Share` が文字しか渡せないので URL を共有する。
- `app.json`:
  - iOS に `NSPhotoLibraryAddUsageDescription` を足した。
  - expo-media-library の plugin は `granularPermissions: []` にした。
  - Android の `READ_MEDIA_*`、`READ_EXTERNAL_STORAGE`、`ACCESS_MEDIA_LOCATION` を `blockedPermissions` に入れた。Google Play の写真と動画の権限の申告を避けるため。Android 13 以降は書き込みだけなら権限が要らず、11 以降は MediaStore に権限なしで足せる。10 以下は `WRITE_EXTERNAL_STORAGE` を使う（残してある）。
- 13 mini でヘッダーの幅が足りるかを見る（Back、Share、Images、Exit Reader の 4 つが並ぶ）。

**背景**（2026-12-08）: リーダーモードで記事内の画像を端末に保存したい。今の `src/components/ArticleReader.js` は `react-native-render-html` で本文を描き、画像には何もしていない（リンクのタップだけ処理）。

**仕様**:
- **1 枚ずつ**: 画像を長押しで「保存」「共有」のメニュー。タップは本文中のリンク付き画像とぶつかるので使わない（全画面表示は後回し）。
- **まとめて**: 記事画面のメニューに「画像をすべて保存（N 枚）」。確認 → 進み具合 → 「12 枚保存、1 枚失敗」のように結果を出す。
- **保存先**: カメラロールに入れるだけ。アルバムは作らない（作るには写真の読み取り許可まで要るため）。
- Web は対象外（ブラウザで保存できる）。

**実装メモ**:
- `expo-media-library` を足す（ネイティブモジュールなので OTA 不可、ストアのビルドが要る）。iOS は追加だけの許可（`NSPhotoLibraryAddUsageDescription`）で頼む。今の `NSPhotoLibraryUsageDescription` はアバター用の英語の文言。
- 画像 URL の拾い方: 相対 URL は記事の URL から解決。遅延読み込みの `data-src` を見る。`srcset` は一番大きいものを選ぶ。
- まとめて保存の対象から外すもの: `width`/`height` 属性が小さいもの（1×1 のトラッキング画像やアイコン）、SVG、重複した URL。
- 流れ: 一時フォルダにダウンロード → 写真ライブラリへ追加 → 一時ファイルを消す。直リンク禁止のサイトでは失敗するので、失敗した数を出すことで割り切る。

**検証**: 長押しで 1 枚保存できること。まとめて保存で枚数と失敗数が合い、トラッキング画像が入らないこと。許可を拒否したときに案内が出ること。webp（iOS 14 以降）・avif（iOS 16 以降）が iOS と Android の両方で保存できるか確かめる。

---

## Track D: コード品質・依存関係

### 9. 依存関係の更新 【P2・小】

- **`axios ^0.21.2` (mobile)**: 古すぎる。0.21.x には既知 CVE（SSRF 等）があり、現行は 1.x。`apps/mobile/src/utils/api.js` ほか使用箇所の breaking change（エラーハンドリング、`AxiosError`）を確認して 1.x へ。使用箇所が薄ければ fetch への置き換えも可。
- **確認のみ**: `moment`（重いが動いている。置換は任意）、`react-native-tab-view ^3.x`（RN 0.83 との整合）。
- **この項目では触らない**: `llama.rn 0.12.4`、`react-native-executorch 0.9.1`、`expo 55`。これらは **#26（一括更新）** で扱う。
- 更新後は EAS ビルドが必要な変更か（ネイティブ側に触れるか）を必ず判定し、コミットメッセージに明記。

### 26. Expo SDK 58 + executorch + llama.rn の一括更新 ✅ 【P1・大】

**完了（2026-11-22）**: 1.0.14 でリリース済み。executorch は 0.11.1（`b7b22d8`）、llama.rn は rc.8 のまま。以下は作業当時の記録。

**方針（2026-10-28 にユーザー決定）**: **次にやりたいのはこれ。`react-native-executorch` / `llama.rn` / Expo SDK 58 の 3 つをまとめて 1 回のビルドで上げる。「そのうちまとめて行おう」= 時期は未定、着手前にこの節を読み直す。**

**進捗（2026-10-28）**: 手順 1〜3（`f04339f` SDK 58 / `724f4c1` executorch 0.11.0 / `fb98dd3` llama.rn 0.13.0-rc.8）→ EAS dev build は iOS / Android とも成功（iOS は iOS 27.1 SDK でビルド）→ 13 mini 実機で回帰確認しながら修正。**残りは手順 4 の残り（翻訳 LFM フォールバック / 信号分離 / ベンチマークの再確認、Duo シミュレーター）と手順 5（1.0.14 提出）**。
- **executorch は `/legacy` ではなく新 API へ移行済み**（`74aa5fb`）。legacy は 0.9 のモデル（コンテキスト 2048）に固定されており、日本語 2817 文字の記事で prompt 2043 トークン → 4 トークンで打ち切り → 要約失敗 / 短縮リトライで品質低下、が起きたため。v0.11.0 版は LFM2.5 16384 / Qwen3 8192（Qwen3.5 は 2048 のまま）。`src/ai/executorch/useExecutorchLLM.js` が legacy `useLLM` と同じ形を返すので呼び出し側は無変更。**初回起動で旧モデルを消し全モデル再 DL（1.0.14 のリリースノートに書く）**
- 実機で見つかって直したもの: `@react-navigation/stack` 7.6 の `InteractionManager`（RN 0.88 で削除）→ 7.x 最新へ / `StyleSheet.absoluteFillObject` 削除で QR 画面のオーバーレイ崩れ / SDK 56 で `@expo/vector-icons` が expo から外れタブアイコンが「?」/ Android dev build の Gradle OOM → `resourceClass: large` / チャット Stop が効かない（元からのバグ + 新 API で prefill 256 トークン分割）
- SemIf judge ベンチは llama.rn rc.8 で completion 中にネイティブクラッシュ → `SHOW_SEMIF_JUDGE = false` で非表示（#25 着手時に調査。iPhone のクラッシュログ `.ips` が必要）
- 残る警告（対応保留）: `react-native-gifted-chat` 2.8.1 が Reanimated 4.7 / Worklets 0.13 で `Dependencies should only be used on the web` / `Cannot copy value of type Date` を出す（動作は正常。最新 3.4.0 はメジャー更新）
- TTS（Kokoro）は AiContext でコメントアウト中のまま legacy import を残している。再有効化するときは新 API への移植が必要
- **llama.rn は 0.12.9 ではなく 0.13.0-rc.8 に決定**: 0.12.9 は RN 0.88 で iOS コンパイル不可（`RNLlama.mm` が `RCTCxxBridge` にキャストして `.runtime` を読むが、RN 0.88 の `RCTBridge+Private.h` からそのクラス宣言が消えている）。duck-typed な `RNLlamaBridgeRuntimeAccess` は rc.2 以降のみ。アプリが使う `initLlama` / `completion` / `tokenize` / `getFormattedChat` / `stopCompletion` / `release` とパラメータ名は rc.8 でも同じ
- **executorch 0.11 の `/legacy` で `GEMMA4_E2B` 定数が消えた** → `models.llm.gemma4_e2b()`（同じ URL: iOS mlx / Android vulkan）に置換。他の 6 モデルの URL は 0.9.1 と完全一致（DL 済みモデルはそのまま使える）。resource fetcher も `/legacy` を使う（0.9.1 と同じ `expo-file-system/legacy` 経路・同じ保存先）
- **Windows で `yarn add` するときは PowerShell から**: Git Bash だと llama.rn の postinstall が Git の `tar` を使い `C:` をリモートホストと解釈して失敗する（yarn が package.json だけ更新して lockfile を更新しない半端な状態になる）。PowerShell なら `System32	ar.exe` が使われ通る
- `yarn test` は**更新前から壊れている**（jest 本体も jest 設定も無く、`react-test-renderer@16`）。jest-expo 58 は `jest` / `@react-native/jest-preset` が peer になった。今回は触っていない
- `expo-doctor` 指摘のうち `app.json` の `privacy`（スキーマ違反）は削除済み。ルートの `package-lock.json`（未追跡）は残っているので EAS 前に削除を検討。`react-native-render-html` は unmaintained 判定（動作には影響なし）

**なぜ「まとめて」が正しいか — 3 つは相互に必須**（調べた結果、単に効率が良いという話ではない）:

| | 現状 | 目標 | 理由 |
|---|---|---|---|
| `expo` | `^55.0.23` | **58.0.20** | SDK 58 が `react-native 0.88.0` / `react 19.3.0` / **`react-native-worklets 0.13.0`** を連れてくる |
| `react-native-executorch` | `^0.9.1` | **0.11.0** | peerDeps が `react-native-worklets >=0.10.0 <0.14.0`。**現状の 0.7.4 では要件を満たせない → Expo の更新が前提**。逆に SDK 58 の 0.13.0 はレンジ内で一致する |
| `llama.rn` | `0.12.4` | **0.13.0-rc.8**（0.12.9 は RN 0.88 でビルド不可） | RN 0.87 互換（bridge runtime の duck-typed アクセス）が入ったのは **0.13.0-rc.2**。**RN 0.88 に上げるなら 0.12.4 のままは危険** |

つまり「Expo を上げると executorch も上げざるを得ず、executorch/RN を上げると llama.rn も上げざるを得ない」。3 つを別々のリリースに分けると、どのビルドも整合しない期間ができる。

**Expo SDK 58 が要求するバージョン**（`expo@58.0.20` の `bundledNativeModules.json` 実測）:

```
react-native                 0.88.0      (現 0.83.6)
react                        19.3.0      (現 19.2.0)
react-native-reanimated      4.7.1       (現 4.2.1)
react-native-worklets        0.13.0      (現 0.7.4)   ← executorch 0.11 の鍵
react-native-gesture-handler ~3.3.0      (現 ~2.30.0) ← メジャー
react-native-pager-view      9.0.7       (現 8.0.0)   ← メジャー
react-native-screens         ~4.30.0     (現 ~4.23.0)
react-native-safe-area-context ~5.10.1   (現 ~5.6.0)
react-native-svg             15.16.0     (現 15.15.3)
react-native-web             ~0.21.4     (現 ^0.21.0)
```

**追加で必要になる依存**（executorch 0.11.0 の peerDeps。現在 `package.json` に無い）:

- `react-native-blob-util >= 0.24.11`
- `@kesha-antonov/react-native-background-downloader >= 4.4.0`

**注意点 / 落とし穴**:

- **SDK 55 → 最新は一気に上げる（2026-10-28 ユーザー決定）**。メジャー 3 つ飛びで、Expo の公式推奨（1 つずつ）とは異なる。代償は「どの段の変更で壊れたか」の切り分けが難しくなることなので、**着手前に SDK 56 / 57 / 58 の changelog（breaking changes）を全部読んで該当箇所を洗い出しておく**。
  - バージョンは `expo@^58` のように明示する（`yarn add expo` 素の「最新」は SDK 59 が出た時点で 59 になる）。着手時に 59 が出ていたら、下の相互依存（worklets レンジ / RN 0.88）を取り直す
  - **`yarn.lock` は消さない**。ルート共有の lockfile で web / functions の推移的依存まで一斉にドリフトし、原因の切り分けがさらに難しくなる。消すのは `node_modules` だけ。ルートに `package-lock.json` も併存しているので yarn に一本化する
  - `npx expo install --fix` は executorch / llama.rn / tab-view / executorch の新 peerDeps には触れない。手動で上げる。`--fix` は差分が出なくなるまで繰り返す
- `react-native-gesture-handler` 2.x → 3.x と `react-native-pager-view` 8 → 9 はメジャー。後者は `react-native-tab-view ^3.1.1` と組み合わせて使っているので**タブ UI の回帰確認が必須**（#9 に「`react-native-tab-view` の RN 整合を確認」という既存メモあり）
- `expo-file-system/legacy` を `apps/mobile/src/ai/ttsService.js` と `apps/mobile/src/ai/llama/download.js` で使っている。**SDK 58 で legacy サブパスが残っているか確認**。消えていれば新 API への書き換えが必要
- executorch は `react-native-executorch/legacy` サブパス経由なら既存コードのまま上げられる（import 元の差し替えのみ）。新 API への移行はこの項目に含めず別途
- llama.rn は **安定版が 0.12.9 止まり**で `latest` タグは RC（`0.13.0-rc.8`）。~~0.12.9 を第一候補~~ → 0.12.9 は RN 0.88 でビルドできないため **RC 必須**（上の進捗参照）。#25 の `decide()` API も RC で使えるようになる
- **iPhone Duo（Apple 初の折りたたみ、2026-10-23 発売、iOS 27）対応**: SDK 58 は iOS 27 / Duo 対応のリリース。内側 7.6" 画面の全面レイアウトには iOS 27.1 SDK（Xcode 27.1）でのビルドが必要（古い SDK のビルドも動くが全面表示から外れる）。RN にヒンジ / 姿勢 API は無く、ウィンドウサイズ基準 + 左右含む各辺の safe area で対応する（以下はまとめ記事ベース。着手時に expo.dev/blog/supporting-iphone-duo で一次確認）
  - `app.json` が `orientation: "portrait"` / `supportsTablet: false`。Duo 内側画面でこれがどう扱われるか（全面か互換表示か）は未確認 → Duo シミュレーターで確認
  - ~~モジュール読み込み時に `Dimensions.get('window')` で固定している箇所~~ → `EmptyScreen` / `ErrorScreen` / `LoadingScreen` を `useWindowDimensions` に置き換え済み（2026-10-28）。`BlurBox/` はどこからも import されておらず、未インストールの `@shopify/react-native-skia` に依存する死にコードなので触っていない
  - EAS のビルドイメージが Xcode 27.1 になっているか確認
- 当然 **EAS ビルド必須**。Windows からクラウドビルドで iPhone 13 mini 実機確認（過去の手順は `docs/llama-rn-post-merge-plan.md`）
- 回帰確認の必須項目: 要約 / 翻訳（Hy-MT2）/ チャット / 信号分離 / ベンチマーク画面 / モデル DL（resource fetcher の経路が変わる）。TTS は現在 `AiContext.js` でコメントアウト中なので対象外
- App Store 提出を伴うなら、過去の 2.5.4（バックグラウンドオーディオ）と JSON Parse の経緯があるため審査ノートの用意を忘れない

**着手順の案**:

1. `apps/mobile` で `yarn add expo@^58` → `npx expo install --fix`（収束するまで）→ `npx expo-doctor`。changelog で洗い出した箇所（`expo-file-system/legacy` 等）を修正
2. `react-native-executorch` を 0.11.0 へ。import 元を `react-native-executorch/legacy` に差し替え、peerDeps 2 つを追加
3. `llama.rn` を 0.13.0-rc.8 へ
   - 1〜3 は**それぞれ別コミット**にする。llama.rn 0.12.4 は RN 0.88 で安全でないため 1 の時点では dev build を作れない可能性が高く、実機確認は 3 の後にまとめて行う。壊れたときはコミット単位で戻して切り分ける
4. EAS development build → iPhone 13 mini 実機で上記の回帰確認。Duo はシミュレーターで開閉・内側画面の表示を確認（`Dimensions.get` 固定箇所の置き換えはここで別コミット）
5. 通ったら production build / 1.0.14 として提出

一次資料: executorch 側の詳細は `docs/MOBILE_ON_DEVICE_AI_PLAN.md`「保留中の検討事項 › react-native-executorch 0.11.0」、llama.rn 側は同書「機能7 › llama.rn 0.13.0-rc の `decide()` API」。

### 11. Web 巨大ページの分割 【P3・中】

`DashboardPage.jsx` 890行 / `FeedsPage.jsx` 709行 / `SetupGuidePage.jsx` 876行。すべてインラインスタイル + 単一ファイル。

- `DashboardPage` から `ArticleCard`, `FeedFilterDropdown`, `ArticleList` を `components/` に抽出。
- スタイルは既存慣行（インラインスタイルオブジェクト）を維持したままファイル分割するだけでよい。CSS 化までは踏み込まない（デグレのリスクに見合わない）。
- **動作を変えない純リファクタ**であること。E2E（`apps/web/e2e/dashboard.spec.ts`）が通ることを完了条件にする。
- #5/#6/#7 の実装と競合するので、Track B の後にやるか、先にやってから Track B に入るか、どちらかに寄せる。

### 12. Redux スタック整理 【P3・中・要調査】

mobile に `@reduxjs/toolkit ^1.5.1` + `redux ^4` + `react-redux ^7` + `redux-logger` が入っているが、状態管理の主役は Context（`FeedsContext`, `UserContext`, `ThemeContext`）に見える。`apps/mobile/src/slices/` の実使用箇所を調査し:
- ほぼ未使用なら Redux 一式を撤去（ボイラープレート由来の残骸の可能性が高い）。
- 使っているなら RTK 2.x / react-redux 9.x へ更新。
判断がつかない場合は調査結果をこのファイルに追記して撤退してよい。

---

## Track E: ドキュメント

### 13. README / ドキュメント同期 【P3・小】

- `README.md` の Deploy 手順が `npx wrangler pages deploy apps/web/dist` になっている。**これはパス引数付きで functions が除外される誤り**。ルートから引数なし `npx wrangler pages deploy` に修正（`wrangler.toml` の `pages_build_output_dir` が使われる）。
- README の Features にオンデバイス AI 機能（要約・翻訳・TTS 等、モバイル 1.0.13 で出荷済み）の記載がない。追記。`README.ja.md` も同期。
- 旧 `docs/PROGRESS.md`（削除済み）が 2026-01-24 で止まっている。Phase 14 以降（AI 機能、1.0.9〜1.0.13 リリース）を追記するか、「以降は git log と MOBILE_ON_DEVICE_AI_PLAN.md を参照」と明記して凍結する。
- 本計画の項目を完了したら、このファイルの表に ✅ を付けること。

---

## Track F: オンデバイス AI（モバイル）

**現状**: `docs/MOBILE_ON_DEVICE_AI_PLAN.md` の Phase 1〜6 が実装・出荷済み。`apps/mobile/src/ai/` 配下に要約 (`useArticleAi.js`)・翻訳 (`useArticleTranslation.js`, Hy-MT2)・TTS (`ttsService.js`)・チャット・信号分離・ベンチマーク UI が揃っている。以下は同計画書に仕様が書かれた未実装分と将来拡張。**各項目の詳細仕様は MOBILE_ON_DEVICE_AI_PLAN.md が一次資料**であり、本書は優先度と着手順だけを定める。

**依存バンプの既定方針**（この Track の項目に着手する前に確認）:
- `react-native-executorch` 0.9.1 → **0.11.0**（2026-10-27 リリース）。0.9.2 で済ませる当初方針は無効。API 全面再構成だが `react-native-executorch/legacy` サブパスが残っており、import 元の差し替えで段階移行できる。peerDeps（`react-native-blob-util >= 0.24.11` など）とネイティブ側が変わるため **EAS ビルド必須**。詳細と着手順は MOBILE_ON_DEVICE_AI_PLAN.md「保留中の検討事項 › react-native-executorch 0.11.0」。
- `llama.rn` 0.12.4 →（2026-10-28 時点）**安定版の最新は 0.12.9（2026-08-04）で、npm の `latest` タグは RC の `0.13.0-rc.8`（2026-10-22）が占めている**。Issue #401 の 3 修正は `0.13.0-rc.5` 以降に入っており、#25 で本命になった `decide()` API（下記 #25 参照）は `0.13.0-rc.7`/`rc.8` でしか使えない。→ **#25 に着手するなら RC を踏む判断が必要**。要約/翻訳の安定性だけなら 0.12.9 止まりが無難。ネイティブ側が変わるため EAS ビルドが必要。
- **この 2 つと Expo SDK 58 への更新は #26（一括更新）として 1 回のビルドでまとめて行う方針（2026-10-28 ユーザー決定）**。3 つは `react-native-worklets` のバージョンレンジと RN 0.88 互換で相互に必須の関係にあるため、分割できない。詳細は #26。

### 14. aiCache の 7日 TTL / eviction 【P1・小】

**問題**: `apps/mobile/src/ai/aiCache.js` に削除ロジックが一切ない（TTL・eviction とも未実装。コード確認済み）。AI 出力キャッシュ（要約・翻訳）が AsyncStorage に無限蓄積し、容量超過時は `setItem` が静かに失敗して以降のキャッシュが効かなくなる。長期使用で確実に破綻する。

**実装方針**: MOBILE_ON_DEVICE_AI_PLAN.md「機能6 › 前提タスク: aiCache の 7 日 TTL 改修」の仕様どおり。
- `isRecordValid` に「`createdAt` から 7 日経過で無効」の lazy 失効を追加。
- `sweepExpiredCache()` を追加（`getAllKeys()` → prefix フィルタ → `multiRemove`）。
- AiContext の mount 時に 1 回 sweep を呼ぶ。
- サーバー側の記事 TTL 7 日（`functions/api/refresh.ts`）と揃える意図。Track A #1（サーバー側クリーンアップ）と対になる改修。
- JS のみの変更なので EAS ビルド不要。

**検証**: `createdAt` を 8 日前に偽装したキャッシュレコードが起動時 sweep で消えること。有効なレコードが残ること。

### 15. バックグラウンド先回り要約 【P2・大】

**内容**: アプリを開いていない間に未読記事の `brief` 要約を端末内 LLM で先回り生成する。MOBILE_ON_DEVICE_AI_PLAN.md「機能6: バックグラウンド先回り要約」に、実行予算・エラー戦略・AppState 遷移時の中断シーケンス・AiContext との競合制御・設定 UI・テスト戦略まで詳細仕様が完成している。**本書からは追加の設計指示はない**。同セクションを読んで着手すること。

**着手条件と注意**:
- #14（aiCache TTL）が完了していること（明示的な前提タスク）。
- `expo-background-task` は 1.0.15 のバックグラウンド更新で導入済み（`apps/mobile/src/utils/backgroundRefresh.js` のタスク登録と、設定画面の実行履歴を流用できる）。ただし LLM を回すのは更新処理より重いので、iOS の実行時間予算は別途確認する。
- iOS の `BGProcessingTask` は実行タイミングが OS 任せで、実機でしか検証できない。計画書の「テスト戦略」「観測性 / 実行履歴」節に従い、Profile 画面の実行履歴表示を必ず先に入れる（これがないと実機デバッグ不能）。
- App Store 審査でバックグラウンド処理の用途説明を求められる可能性がある。過去に 2.5.4（バックグラウンドオーディオ）でリジェクト経験があるため、審査ノートに用途（端末内 AI 処理、通信は自社 API 2 本のみ）を明記する。

### 16. 本文読み上げ (Reader Mode TTS) 【P3・中】

**内容**: 現在の読み上げは要約のみ（`ArticleReadAloudControls.js` は `summaryToSpeakableText` を使用）。MOBILE_ON_DEVICE_AI_PLAN.md「Phase 7: 本文読み上げ検討」のとおり、Reader Mode 本文の段落単位読み上げに拡張する。

**方針**: 段落分割・一時停止/再開・前後の段落スキップ・読み上げ位置管理。まずはアプリ表示中の再生に限定し、ロック画面操作・バックグラウンド再生はやらない（App Store 2.5.4 リジェクトの再発回避。`enableBackgroundPlayback: false` を維持する）。JS のみで実装可能なはず（expo-audio は導入済み）だが、着手時に確認すること。

### 17. 意味検索 (embedding) 【P3・大・要ユーザー判断】

**内容**: MOBILE_ON_DEVICE_AI_PLAN.md「将来拡張 › 意味検索」。記事の embedding を端末内で生成・SQLite に保存し、保存済み記事を自然文で検索する。計画書自身が「LLM チャットより RSS リーダーとしての価値が高い可能性」と評価している。

**注意**:
- Track B #6（キーワード検索）とは別物。#6 はサーバー側 ilike の軽い機能で先に出す。意味検索はその後、検索 UI を共有する形で載せる。
- embedding モデルの選定（executorch の text embedding 対応状況）、生成コスト、インデックス方式の調査が先。**まず調査スパイクを 1 セッション実施し、結果をこのファイルと MOBILE_ON_DEVICE_AI_PLAN.md に追記してから実装判断**とする。
- 関連記事チャット（Phase 8）と音声ダイジェストは、意味検索の基盤（embedding + SQLite）ができてから再評価。本計画では対象外。

---

### 25. 自然言語ハイライトルール (SemIf 方式) → 話題ハイライト ✅ 【P3・中・1.0.18 で出荷】

> **2026-12-04**: 自然文のルールではなく、決めた話題（と AI が挙げた候補）から選ぶ形で、d1 2B の `decide()` を使って作った。下の「25・30 の実装メモ」を参照。以下は保留していたときの記録。

**内容**（2026-09-21 保留）: ユーザーが関心を自然文で書き、新着記事の title + description を llama.rn (Qwen3.5 2B) で 1 トークン判定してハイライト / 「要チェック」セクション / #15 の対象選定に使う。記事を隠す用途は #20 の却下理由により含めない。

**一次資料**: `docs/MOBILE_ON_DEVICE_AI_PLAN.md` 機能7（方式・実測値・llama.rn の制約・実行モデル・着手前の検証項目）。判定関数 `apps/mobile/src/ai/llama/judge.js` と Benchmark 画面の `judge` kind は実装済み。

**着手条件**: FeedOwn の実フィード 30〜50 件で単純条件ルールの正解率と p の分離を確認できること。llama.rn Issue #401 の修正状況と 0.12.9 バンプも合わせて確認。

**ランタイムが 3 択になった（2026-10-28）** — 着手時に同じフィクスチャで横並び比較してから決める。詳細は MOBILE_ON_DEVICE_AI_PLAN.md 機能7:

- **(a) llama.rn 0.13.0-rc の `decide()` API — 第一候補**。PR #408/#412 で "typed decision models (System One)" が入り、**本機能で手書きしていた SemIf 方式がライブラリ機能になった**。`noul`/`choice`/`score` 型の質問を 1 回答 1 forward・生成トークンゼロ・キャリブレーション済み確率で答える。readout に `openjev`/`jev` が実装済みで、Issue #401 の回避策も不要になる。対応モデルに **LiquidAI d1-omni-600M（600M, LFM2 系）** があり、**Qwen3.5 2B（1.28 GB）を 3 つ目の DL として入れる前提が崩れる可能性がある**。リスクは **iOS 実機が上流未検証**・RC 系列・embedding モードのモデルは `completion()` 不可（セッション共用に影響）。
- **(b) llama.rn 従来方式 + Qwen3.5 2B**。2026-09-21 に実測済みで `judge.js` も実装済み。確実だが追加 DL 1.28 GB。
- **(c) executorch 0.11.0 で logits 直読 + LFM2.5**。生成ループが TS 化され `Tensor.getData()` で logits を読める。既存の LFM2.5 ロード経路に相乗りできるので**追加 DL ゼロ**。

(a) を採る場合 `judge.js` は不要になる。

**llama.rn のバージョン（2026-11-21）**: npm `latest` は `0.13.0-rc.12`（11/17）。rc.10〜12 で例外処理の改善（#426, #430）、`decide()` の修正、llama.cpp の同期 3 回。アプリは embedding / `n_keep` / `decide()` を使っていないので、1.0.14・1.0.15 は rc.8 のまま出した。本項目に着手するとき（`decide()` を使うとき）にまとめて上げる。

### 29. 今日のまとめボタン ✅ 【P3・中・1.0.18 で出荷】

> **2026-12-04**: 下の仕様案の 2 段階（d1 2B で話題に分け、話題ごとに生成モデルでまとめる）で作った。判断記録の 2026-12-04 セッションを参照。以下は作る前の記録。

**背景**: 全体チャット（全記事を相手に自由に質問）で聞かれそうなのは「〇〇の話ある？」と「今日の重要なニュースは？」。前者はキーワード検索と #17 で足りる。後者は質問が決まっているので、チャット画面を作らずに 1 回の生成で答えられる。1〜2B のモデルは、自由に質問させるほど存在しない記事を挙げやすい。

**仕様案**:
- ホームのボタンから、直近 30 件程度の記事のタイトルと概要を渡し、話題ごとに数行でまとめさせる。各話題から元の記事を開けるようにする。
- 精度を上げる下ごしらえ: 先に判定モデル（`decide()` の `choice`）で記事を決まった話題ラベル（AI、政治、経済、開発ツールなど）に分け、話題ごとに生成モデルでまとめる。「分類しながら要約して」と一度に頼むより安定する。
- 使われるようなら、まとめから質問を続けられるようにして全体チャットに広げる。手戻りはない。
- #21（今日のダイジェスト）は記事ごとの要約を並べる案で、こちらは記事をまたいだまとめ。#21 は #15 待ちのまま。

**着手条件**: 引継ぎ書の手順 8（結果は `llama-rn-post-merge-plan.md` のフェーズ G）で、LFM3-1.7B（llama.rn）と LFM2.5 1.2B（executorch）に同じプロンプトを流し、話題の分け方と作り話の有無を見る。出来が悪ければ全体チャットも見送る。

### 30. 記事チャットの「記事に書いてある？」ガード ✅ 【P3・小・1.0.18 で出荷】

> **2026-12-04**: d1 2B の `noul` で作った。AI Settings の設定（既定オフ）。下の「25・30 の実装メモ」を参照。

**内容**: 記事チャットで、生成する前に「質問への答えが記事の中にあるか」を判定モデル（`decide()` の `noul`）で判定する。無ければ生成せず「この記事には書かれていません」と返す。

**理由**: 小さいモデルが記事に無いことを作る問題に直接効く。1 問あたり 1 回の forward で、生成トークンはゼロなので遅くなりにくい。UI はほぼ変わらない。判定モデルの使い道の中で優先度が一番高い。

**着手条件**: 引継ぎ書の手順 9（同）で、記事と質問の組（答えがある／無い）のフィクスチャを判定ベンチに足して当たり方を測る。#25 と同じランタイム（`decide()` か Qwen3.5 2B か bge-m3-zeroshot）で動かせるので、#25 と一緒に決める。

### 25・30 の実装メモ（2026-12-04）

- **#25 話題ハイライト**: AI Settings の「Article Checks › Highlight Topics」で、決めた話題（`ai/decision/topics.js` の 12 個）から最大 3 つを選ぶ。選ぶと d1 2B（1.1GB）をダウンロードする。記事一覧（Articles タブ）が表示されている間、未読の記事を `decide()` の `noul` で判定し（話題ごとに 1 問、1 回の呼び出しでまとめて聞く）、p ≥ 0.6 の話題をカードのチップに出す。結果は AsyncStorage に記事ごとに保存し、同じ記事・話題は判定し直さない。
  - 判定は llama.rn の「バックグラウンドのセッション」で動く（`runWithLlamaRn({ background: true })`）。一覧から離れる（記事を開く）と止まり、翻訳やチャットのガードが始まるときは譲る。動いている間は executorch が外れるので、AI が他で使われていないときだけ始める。
  - シミュレーター: 未読 12 件を判定し、スマホの記事 3 件と YubiKey の記事（Security）に正しく付いた。ソニー α7 の記事に「Smartphones」が付いた誤りが 1 件。
- **#30 チャットのガード**: AI Settings の「Check Chat Questions」（既定オフ）。オンのとき、送った質問ごとに d1 2B で「質問の答えが記事に書いてあるか」を判定し、p < 0.35 なら生成せず「この記事には、その答えは書かれていないようです。」と返す。続けて聞く質問のために、直前の質問も一緒に渡す。プリセットの質問（「この記事だけでは答えられない疑問は？」など）は記事全体についての質問なので判定しない。判定が失敗したときは止めずに生成する。
  - シミュレーター: 「送信できるファイルの最大サイズは？」は p=0.01 で断り、「新たに対応した機種は？」は p=0.92 で通して、LFM2.5 が正しく答えた。
- **話題の候補を AI で作る**（2026-12-04）: 「Suggest Topics from My Feeds」を押すと、生成モデル（AI Summary で選んだモデル）が最近の記事タイトル 60 件を読み、分野名を最大 8 個挙げる。ボタンとして「From your feeds」の下に並び、固定の 12 個と同じように選べる。d1 2B への問いは「この記事は『○○』の話題ですか？」。キーは分野名から作るので、同じ名前が再び挙がれば選択と判定結果が残る。作り直すのはボタンを押したときだけ。
  - プロンプトの経緯（LFM3、シミュレーター）: 「よく出てくる話題を挙げて」ではタイトルを書き写した。例として挙げた分野名（音楽・旅行）は答えに混ざった。タイトルを先に置き、指示を最後に書き、例を出さずに「8 文字以内の名詞、3 件以上の記事が当てはまる分野」と頼むと、「ゲーム・アニメ・漫画」「技術・スマホ・PC」「税金・財政・政策」のような候補になった。「電話番号・カード・認証」のような寄せ集めも混ざる。LFM2.5 では未確認（長い一覧の指示に従うのが苦手なので、質は下がる見込み）。
- **残り**: 実機での速さ（特にガードの入れ替えで何秒増えるか）とメモリ。キーワード・話題・For you のチップが並ぶと、フィード名が短く切れる。

### 31. 判定モデルの応用案（未整理） 【P3】

項目を立てるほどではないが、判定ベンチができたら同じ仕組みで試せる案。どれも記事を隠さず、印やバッジを付けるだけにする（#20 の却下理由）。

- **記事の種類バッジ（`choice`）**: ニュース、解説、意見、リリース告知、PR・宣伝、求人などをカードに小さく表示する。
- **同じ出来事の印（埋め込み + `noul`）**: 複数のフィードが同じ出来事を報じているとき、埋め込みで候補のペアを絞り、「同じ出来事か」を判定して「他に n 件」のバッジを付ける。**折りたたまない**（#22 は折りたたみ案で却下済み）。埋め込みは未導入で、#17 か「好きな記事に近い新着の印」（引継ぎ書の手順 7、#32 として出荷）の結果次第。
- 効果は小さめ:
  - **釣りタイトル度（`score`）**: タイトルと本文のずれを点数にして印を付ける。
  - **本文不足の判定（`noul`）**: ペイウォールや抜粋だけの記事を見分け、要約の前に「全文取得」を促す。いまのヒューリスティックで足りていれば不要。
  - **要約の自己チェック（`noul`）**: 要約に本文に無いことが含まれていないかを判定し、怪しければ作り直す。

### 32. お気に入りに近い新着の「For you」印 ✅ 【P3・中・1.0.18 で出荷】

**内容**（2026-12-04）: お気に入りの記事を埋め込み（bge-m3 Q4_K_M、0.44GB、1024 次元）にし、その平均に近い新着の記事カードに「For you」のチップを付ける。関心を文章で書かなくてよい（#25 との違い）。

**仕様**:
- AI Settings の「Recommendations › Similar to Favorites」で オン にすると、モデルをダウンロードする。既定は オフ。
- 印を付ける記事: 読み込んだ記事（お気に入りは除く）を、お気に入りの平均ベクトルとの近さで並べ、上位 10%（最大 5 件）のうち、一覧全体の平均より 1 標準偏差以上近いものだけ。お気に入りが 3 件未満なら付けない。近さの値は幅が狭く決め打ちの基準値が立たないため、順位と一覧の中での飛び抜け方で決める。
- 埋め込みは記事ごとに 1 回だけ作り、AsyncStorage に int8 で保存する（1 件 約 1.4KB、上限 700 件）。読み込まれていない記事の分は保存時に捨てる。
- CPU で動かす（`n_gpu_layers: 0`）ので、executorch の要約モデルは外さない。翻訳（llama.rn）が始まるときは、埋め込みを止めて解放してから読み込む（`stopEmbedding()`）。
- コード: `apps/mobile/src/ai/similar/`。

**シミュレーターでの確認**（2026-12-04）: お気に入り 13 件（ほとんど食べ物の記事）のテスト用アカウントで、50 件中 5 件に印が付き、5 件とも食べ物・飲食店の記事だった。

**実機の速度**（2026-12-05、iPhone Air、ストア版 1.0.18 の Model Benchmark）: CPU で 1 件 190 ms、読み込み 0.5 s。

**CPU のままにする**（2026-12-05 判断）: GPU にするには、#25 と同じ `runWithLlamaRn` の裏方セッションに載せ、一覧の更新ごとに生成モデルを外すことになる。埋め込みは記事ごとに 1 回だけ作って保存するので待つ場面が無く、得られるものが小さいので見送った。理由の詳細は `llama-rn-post-merge-plan.md` の「iPhone Air での実測」。

**残り**: メモリ。翻訳の開始で埋め込みが止まること。モデルの削除。

---

## Track G: 新機能提案

プロダクト方針（15年来の RSS リーダーユーザー向け・シンプルさ重視・無料枠運用）に沿う範囲の新機能。各項目は独立しており、価値が薄いと判断したら個別に見送ってよい。**却下した場合はこの表に「見送り + 理由」を書き残すこと**（過去に OPML モバイル版・プッシュ通知・Web 共有ボタンを「不要」と判断した経緯があり、同じ議論を繰り返さないため。なお「不要」としたのはサーバーからのプッシュ通知で、端末内で完結するローカル通知は 1.0.15 で新着通知として出荷済み）。

### 18. フィード自動発見（サイト URL からの追加）【P2・小】

**問題**: `POST /api/feeds` は直近の修正（`5c6119a`）で HTML ページを**拒否**するようになった。正しい防御だが、ユーザー体験としては「サイトの URL を貼ったらフィードを見つけてほしい」が本来の理想形。RSS URL を探し当てられる人しかフィードを追加できないのは、初心者への障壁。

**実装方針**:
- `functions/api/feeds/index.ts` の POST で、取得結果が HTML だった場合に即拒否せず、`<link rel="alternate" type="application/rss+xml">` / `application/atom+xml` を探す（linkedom は `article-content.ts` で導入済み）。
- 見つかった候補 URL を再取得してフィードとして検証し、通れば**その URL で**登録。レスポンスに `discoveredFrom` を含め、UI で「サイト URL からフィードを検出しました: {url}」と表示。
- 候補が複数ある場合（RSS と Atom 併設等）は最初の 1 件でよい。見つからなければ従来どおりのエラー。
- リダイレクトは 3 回まで、fetch タイムアウトは既存実装に合わせる。
- Web `FeedsPage.jsx` / Mobile `Read.js` のエラーメッセージ文言を更新。

**検証**: `https://example-blog.com/`（HTML トップページ）を入れてフィードが登録されること。フィードを持たない HTML サイトで妥当なエラーが出ること。既存テストの「HTML 拒否」ケースを「HTML→発見試行」に更新。

**実装計画（2026-07-07 詳細化・未着手）**:

1. **`functions/api/feeds/index.ts`**（本体）
   - `onRequestPost` 内の fetch(10s timeout, UA) → `looksLikeFeed` → `hasFeedItems` を `fetchAndValidateFeed(url): { ok, xmlText?, errorMessage? }` に切り出す（発見後の再検証で再利用するため）。
   - `discoverFeedUrl(html, pageUrl): string | null` を追加: `parseHTML`（linkedom、functions は同一バンドルなので依存追加なし）で `<link>` を走査。条件は `rel` トークンに `alternate` を含み `type` が `application/rss+xml` / `application/atom+xml`（大文字小文字無視）。**document order の先頭1件**を採用（WordPress はコメントフィードが後ろに並ぶ通例）。`new URL(href, pageUrl)` で相対 URL を解決、http/https 以外は棄却。
   - `looksLikeFeed` が false の分岐で発見を試行 → 発見 URL を `fetchAndValidateFeed` で再取得・再検証（**再帰しない**: 発見先がまた HTML なら即エラー）→ 通れば**発見 URL で** DB 登録（既存 unique 制約が重複防止に働く）。レスポンスに `discoveredFrom: <元のサイトURL>` を追加。
   - 失敗時のエラー文言は「フィードではなく、ページ内からもフィードを発見できなかった」旨に更新。
   - 既存経路（フィード URL 直貼り・OPML）への影響なし。増えるのは従来即 400 だった HTML での追加 fetch 1回のみ。
2. **`functions/test/api.spec.ts`**: ①HTML + link あり → 201・登録 URL が発見 URL・`discoveredFrom` 返却 ②相対 href が絶対解決 ③link なし HTML → 400 ④発見先がまた HTML → 400（非再帰）。着手時に既存 fetch モックが「1回の追加リクエスト」に対応できる構造か先に確認すること。
3. **`apps/web/src/pages/FeedsPage.jsx`**: `handleAddFeed` 成功時に `response.discoveredFrom` があれば発見した旨の toast に出し分け。入力欄ヒントに「サイトの URL でも OK」を追加。
4. **Mobile `apps/mobile/src/contexts/FeedsContext.js` + `scenes/read/Read.js`**: 同様の成功メッセージ出し分けのみ（JS のみ）。
5. **docs**: `docs/API.md` に `discoveredFrom` と HTML 時の挙動変更を追記。完了後に本計画の #18 へ ✅。

作業順は 1→2（ここで機能完結・デプロイ可能）→3→4→5。規模: サーバー +80行程度 + 同量のテスト。

### 19. フィードのフォルダ分類 ❌ 【P2・中】

**問題**: フィードがフラットな 1 リストしかない。数十フィード購読する古参ユーザーには分類が必須級の機能。OPML には元々フォルダ構造（nested outline）があるのに、インポート時に捨てている。

**実装方針**:
- スキーマ: `feeds` に `folder TEXT DEFAULT NULL` を追加（専用テーブルは過剰。フォルダ名の実体はフィード行に持たせる）。マイグレーション SQL を `docs/SUPABASE_SETUP.md` に追記し、**既存セルフホスター向けの ALTER TABLE 手順を明記**。
- API: `GET/POST/PATCH /api/feeds` で `folder` を受け渡し。
- Web: `FeedsPage.jsx` でフォルダごとのグループ表示（折りたたみ可）、フィード編集でフォルダ名の設定・変更。`DashboardPage.jsx` のフィード選択ドロップダウンにフォルダ見出し + 「フォルダ全体」選択肢（`feedId` の複数指定 or `folder` パラメータを API に追加）。
- Mobile: フィードドロップダウンにフォルダ見出し表示。編集 UI は Web 優先で、Mobile は表示のみから始めてよい。
- OPML: エクスポートで `<outline>` をネスト、インポートで親 outline 名を `folder` に反映（`FeedsPage.jsx` 内の既存実装を拡張）。

**検証**: フォルダ付き OPML（Feedly エクスポート等）をインポートして構造が保持されること。フォルダ選択で記事が絞り込まれること。

### 20. キーワードミュート ❌ 【P3・中】

**内容**: 指定キーワードをタイトルに含む記事を一覧から隠す。ノイズの多いフィードを購読し続けるための古典的パワーユーザー機能。

**実装方針**:
- 保存先: `user_profiles` に `mute_keywords TEXT[] DEFAULT '{}'` を追加（専用テーブルは不要。上限 50 件程度を API 側で強制）。
- 適用場所: **クエリ時**にフィルタ（`functions/api/articles/index.ts` で `NOT ilike ANY`）。保存時に落とす方式は「ルールを消しても記事が戻らない」ので不採用。未読件数 (#7) のカウントにも同じフィルタを適用して整合させる。
- UI: Web `SettingsPage.jsx` / Mobile `Profile.js` にキーワード追加・削除 UI。
- `docs/API.md` / `docs/SUPABASE_SETUP.md` 更新。

**検証**: キーワード追加で該当記事が一覧から消え、削除で戻ること。大文字小文字・日本語で機能すること。

### 21. 今日のダイジェスト画面（モバイル）⏸ 【P3・中・#15 完了後】

**内容**: #15（バックグラウンド先回り要約）で貯まった `brief` 要約を活かし、「今日の未読ダイジェスト」を 1 画面で流し読みできるようにする。先回り要約の価値を体感できる場所を作る、という位置づけ。

**実装方針**:
- Home のヘッダーかタブに「Digest」導線を追加。未読記事のうち**要約キャッシュが存在するもの**を新しい順に最大 20 件、要約カード（フィード名 + タイトル + brief 要約 3 行）で表示。タップで ArticleDetail へ。
- 要約が無い記事はその場で生成**しない**（一覧表示を重くしない）。「n 件は未要約」とだけ表示。
- 既存 TTS (`ttsService.js`) で上から連続読み上げボタンを付けると、AI 計画の将来拡張「音声ダイジェスト」の最小版になる（画面表示中のみ。バックグラウンド再生はしない）。
- 新規ネイティブ依存なし。

**検証**: 先回り要約済み記事だけがカード表示されること。連続読み上げが最後まで走り、途中停止できること。

### 22. 重複記事のグルーピング ❌ 【P3・小】

**内容**: 同じ話題を複数フィードが配信した場合（同一ソースの転載や、プレスリリース起点の同文記事）に、一覧で重複を折りたたむ。

**実装方針**:
- まずは**クライアント側のみ・厳密一致**で始める: 正規化 URL（クエリの `utm_*` 等を除去）または正規化タイトル（空白・記号を圧縮）が一致する記事を 1 カードにまとめ、「他 n フィード」バッジで展開可能に。
- Web は `DashboardPage.jsx`（#11 の分割後なら `ArticleList`）、Mobile は `Home.js` の表示層のみ。API・スキーマ変更なし。
- 類似度ベース（embedding）のグルーピングは #17（意味検索）の基盤ができたら再検討。この項目ではやらない。

**検証**: 同一 URL を配信する 2 フィードを購読し、1 カードに畳まれること。展開で両方の記事に到達できること。

### 23. Web の PWA 化 ⏸ 【P3・小】

**内容**: Web 版をインストール可能な PWA にし、アプリシェルをオフラインキャッシュする。モバイル #8（オフラインキャッシュ）の Web 版に相当する最小限。

**実装方針**:
- `vite-plugin-pwa` を `apps/web` に追加。manifest（アイコンは既存ロゴ流用）+ service worker で**静的アセットのみ** precache。
- **API レスポンスは service worker でキャッシュしない**。`/api/*` は NetworkOnly に明示設定する（既存の `Cache-Control: no-store` 問題を SW レイヤーで再発させないこと。過去に Recommended Feeds のキャッシュ不整合でハマった経緯がある）。
- 記事データのオフライン表示までは踏み込まない（欲しくなったら別項目として起票）。
- デプロイ後に SW 更新が正しく配信されるか（旧 SW が居座らないか）を必ず確認。`registerType: 'autoUpdate'` を使う。

**検証**: Lighthouse PWA チェック合格。デプロイ 2 回目で新アセットが反映されること。オフラインでシェルが開き、API 依存部分は適切なエラー表示になること。

### 24. Web AI 要約・翻訳（Chrome Built-in AI）【P2・小】

**内容**（2026-07-07 採用）: モバイルのオンデバイス AI と同じ「API キー不要・プライバシー・オンデバイス」の思想を Web にも通す第一歩。Chrome 138+ に標準搭載された Built-in AI（Gemini Nano ベースの `Summarizer` / `Translator` API）を feature detect して使う。モデルのダウンロード・管理はブラウザの責務なので、こちらの実装は薄い。

**実装方針**:
- リーダーモード（`ArticleReader.jsx` / `/api/article-content`）で抽出した本文を入力に、「要約」「翻訳」ボタンをリーダーモード表示時に追加。
- `'Summarizer' in self` 等で feature detect し、**非対応ブラウザではボタン自体を出さない**（フォールバック実装はしない）。
- `availability()` が `downloadable` の場合は初回にモデル DL が走るので、進捗 UI（`downloadprogress` イベント）を出す。
- 出力はドロワー/モーダル内の記事本文上部にカードで表示。トークン化済みのデザイン（`tokens.js`）に従う。
- API キー・サーバー変更・スキーマ変更なし。web のみで完結。

**見送った拡張**: WebLLM/WebGPU による全ブラウザ対応（Phase B）は、モデル 400MB+ の DL UX・Cloudflare Pages の 25MB/ファイル制限（配信は R2 か HF CDN 必須）・タブのメモリ消費など課題が重く、Phase A の利用状況を見てから再判断。

**検証**: Chrome 138+ で要約・翻訳が動くこと。Firefox/Safari でボタンが出ず既存機能に影響がないこと。Google の API は Origin Trial 期を経て仕様変動があったため、実装時に MDN で最新のシグネチャを確認すること。

---

## 実装セッション向け共通ルール

1. 1項目 = 1ブランチ = 1PR 相当の粒度でコミットする。コミットメッセージは既存の慣行（`fix(functions): ...` / `feat(web): ...`）に従う。
2. API を変えたら `docs/API.md` を、スキーマ/RPC を足したら `docs/SUPABASE_SETUP.md` を同時に更新する。
3. functions のテスト(`functions/test/api.spec.ts`)、web の E2E がある領域を触ったらテストも更新する。
4. デプロイはルートから `npx wrangler pages deploy`（パス引数なし）。
5. Track F の項目を実装したら `docs/MOBILE_ON_DEVICE_AI_PLAN.md` の該当フェーズ/進捗節も更新する（同計画書の「ドキュメント更新ルール」に従う）。
6. 応答は簡潔に。編集後の長いまとめは不要（ユーザーの好み）。
