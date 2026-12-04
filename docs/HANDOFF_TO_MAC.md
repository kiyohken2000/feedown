# Mac セッションへの引継ぎ: LFM3-1.7B を llama.rn で動かす

**作成日**: 2026-11-30（Windows セッション）

> **2026-12-05 Mac**: 結果はモバイル 1.0.18 に入れて出荷した（2026-12-05 公開）。LFM3 は AI Settings で選べる生成モデルとして、d1 2B は #25・#29・#30 の判定に、bge-m3 は #32 For you に使っている。残りは実機での確認だけで、その一覧は `docs/llama-rn-post-merge-plan.md` の「1.0.18 に入れたもの」に移した。実機で確かめ終えたら、このファイルは消してよい。
>
> **2026-12-04 Mac**: 手順 1〜9 のシミュレーター分は終わった。llama.rn は rc.12 ではなく rc.13 に上げた。結果は `docs/llama-rn-post-merge-plan.md` の「フェーズ G」。残りは実機での速度・メモリと `decide()` の確認。決めて欲しい点のうち、LFM3 を使う・判定は d1 2B・rc.13 で出す、は決まった (フェーズ G の「判断」)。埋め込みは保留。

このファイルは、着手に必要な事実と決めて欲しい点をまとめたもの。終わったら削除する。前回の引継ぎ（#27 新着通知）は 1.0.16 と 1.0.17 で完了済みなので、内容を置き換えた。

## 目的

Liquid AI の LFM3-1.7B（2026-10-27 公開）が FeedOwn の端末内AIで使えるかを確かめる。

使い道の候補は、記事全体を相手にするチャット（下の「後続」）。直近の記事一覧を長い入力として渡す使い方で、LFM3 は入力を最大256Kトークン受け付け、4bit量子化で約1GBと小さい。

今回は **動くか、速度とメモリ、答えの質を測るところまで**。本番の機能に組み込むかは、その結果を見て決める。

2026-12-04 に、下の「追加の確認」を2つ足した（手順 6〜9）。bge-m3 系の2つのモデルと、生成・判定の使い道（`BRUSHUP_PLAN.md` の #29・#30）。どれも rc.12 に上げた後に測り、結果は手順 5 と同じ `docs/llama-rn-post-merge-plan.md` に記録する。

## Windows で確認済みの事実

| 経路 | LFM3 | 根拠 |
|---|---|---|
| llama.rn `0.13.0-rc.8`（今入っている版） | ✗ | Android 用バイナリの形式名が `lfm2` / `lfm2moe` までで、`lfm3` がない |
| llama.rn `0.13.0-rc.12`（npm の `latest`、2026-11-17） | ✓ | 同梱の llama.cpp は b12445（ef3848f）。`src/llama-arch.cpp` に `LLM_ARCH_LFM3 "lfm3"` がある。モデル側の要件は b11960 以上 |
| react-native-executorch `0.11.1`（今入っている版、npm の最新の安定版） | ✗ | 用意されているモデルは LFM2.5（350M / 1.2B / 2.6B）まで。1.0.0 は開発版（nightly）しか出ていない |

- モデルは公式の `LiquidAI/LFM3-1.7B-GGUF` を使う。ファイル名は Liquid の資料では `LFM3-1.7B-Q4_K_M.gguf`。
  - URL の候補: `https://huggingface.co/LiquidAI/LFM3-1.7B-GGUF/resolve/main/LFM3-1.7B-Q4_K_M.gguf`
  - ファイル名と正確なサイズは未確認。`curl -sIL` で確かめて `expectedBytes` に入れる。
- Liquid は「新しいチャットテンプレートを含んだ GGUF を使うこと」としている。古い GGUF だとテンプレートが合わない。
- ツール呼び出しは `<tool_call>` タグで出す形式。今回は使わない。
- モデルの説明書きでは、複雑な多段の推論やコーディングには向かないとされている。

## 現状のコードで関係するところ

- **`apps/mobile/src/ai/models.js`**: 要約・判定・記事チャットの汎用LLMは **executorch**（既定は LFM2.5 1.2B）。
  - `contexts/AiContext.js:118` の `useExecutorchLLM` が実行する。
  - 呼び出し側（`useArticleAi.js`）は `llm.configure()` と `llm.generate(messages)` を使う。
- **`apps/mobile/src/ai/llama/models.js`**: llama.rn で動かすのは、翻訳用の Hy-MT2 と判定ベンチの候補（`SEMIF_JUDGE_MODELS`）だけ。
  - 冒頭のコメントに「Phase F で executorch のほうが汎用用途で 55% 速かったので、汎用LLMは executorch のまま」とある。LFM3 を採用すると、この方針を変えることになる。
- **`contexts/AiContext.js:214` の `runWithLlamaRn({model, contextParams, onSession})`**: executorch を止めて、400ms 待ってから `initLlama`（既定は `n_ctx: 4096`、`n_gpu_layers: 99`）を呼ぶ。`onSession(ctx)` の中で `ctx.completion()` を呼び、終わったら release する。同時に1つしか実行できない。
- **`apps/mobile/src/ai/benchmark.js:454` の `runLlamaRnBenchmark`**: llama.rn 用のベンチ。
  - `targetModel.llamaModel` を受け取るが、プロンプトは翻訳用（`BENCHMARK_PROMPTS_TRANSLATION` を `buildHyMt2PromptText` に通す）に固定されている。
  - `stop` に `<|im_end|>` が入っていない。LFM 系の終了トークンなので、足すか、テンプレート任せで止まるかを確認する。
- **`benchmark.js:104` 付近の一覧**: ベンチ画面のモデル一覧。Hy-MT2 と `SEMIF_JUDGE_MODELS` を並べている。

## やること

1. **llama.rn を rc.8 → rc.12 に上げる**（`apps/mobile/package.json:51`、`yarn workspace mobile add llama.rn@0.13.0-rc.12`）。
   - rc.9〜rc.12 のリリースノートで、API の変更と壊れる変更を確認する。メモには「RC を踏むかが判断ポイント」とあり、rc.8 で一度踏んでいる。
   - アプリ本体（ネイティブ）が変わるので、dev client の作り直しが必要。OTA では配れない。
2. **上げたことで既存機能が壊れていないか確かめる**:
   - 翻訳（Hy-MT2）が動くこと。
   - ベンチ画面の判定ベンチ（Qwen3.5 2B / 0.8B）が前と同じ傾向の結果を返すこと。
3. **LFM3 をベンチに足す**:
   - `llama/models.js` に `LFM3_1_7B` を足す。`id`、`url`、`expectedBytes`、`minDeviceRamBytes: RAM_TIER.TIER_4GB`、サンプリング設定を入れる。サンプリングは、モデルの説明書きの推奨値を確認して入れる。
   - ベンチに汎用プロンプト（要約とチャット）を流す経路を足す。executorch のベンチと同じプロンプトを使うと、LFM2.5 1.2B と直接比べられる。
   - ベンチ画面の一覧に出す。本番の UI には出さない。
4. **シミュレーターで確認する**:
   - 読み込めること（形式名のエラー `unknown model architecture` が出ないこと）。
   - チャットテンプレートが効いて、まともな文章が返り、ちゃんと止まること。
   - 長い入力を渡せること。例: 直近30件のタイトルと概要をつないで `n_ctx` を 8192〜16384 に上げ、「この中で〇〇の話は？」と聞く。
5. **結果を `docs/llama-rn-post-merge-plan.md` に記録する**。LFM2.5 1.2B（executorch）と比べた、読み込み時間、最初の1文字が出るまでの時間、出力の速度、答えの質を書く。

## 追加の確認: bge-m3 系の2本（2026-12-04 追加）

rc.12 に上げたついでに、bge-m3 系の2つのモデルが FeedOwn の用途で使えるかを測る。どちらも文章を生成しないモデルで、LFM3 とは別の話。結果は LFM3 と同じく `docs/llama-rn-post-merge-plan.md` に書く。

### 先例: Ember（`kiyohken2000/5ch-browser-template`）のモバイルアプリ

Ember は llama.rn `0.13.0-rc.9` で `bge-m3-zeroshot-v2.0` を「曖昧 NG」の判定に使っていて、iOS 実機で動いている。コードは `gh api repos/kiyohken2000/5ch-browser-template/contents/<path>` で読める。

- **`apps/mobile/src/ai/catalog.js`**: モデルの定義。
  - URL: `https://huggingface.co/votepurchase/bge-m3-zeroshot-v2.0-GGUF/resolve/main/bge-m3-zeroshot-v2.0-Q4_K_M.gguf`
  - サイズ: 438,373,760 バイト
  - sha256: `5d41a1d3c7dd256f688f0338b4e895537880e5f31d1ac832699e6e7a530bad7c`
  - 4GB 端末で動かしている。
- **`apps/mobile/src/ai/engine.js`**: 読み込みの設定が生成モデルと違う。
  - `initLlama` には `embedding: true`、`pooling_type: 'rank'` を渡す。`n_ctx`、`n_batch`、`n_ubatch` は 2048 にそろえる。
  - そのあと `ctx.parallel.enable({ n_parallel: 1, n_batch: 2048 })` を呼ぶ。
- **`apps/mobile/src/ai/judge.js`**: 判定のしかた。
  - **`ctx.rerank()` はネイティブで落ちる**ので、`ctx.parallel.rerank(本文, [仮説])` を使う。
  - 返るロジットは1つ目だけ。確率は `1 / (1 + exp(-2.2 * logit))` で近似している（倍率 2.2 は Ember のベンチ12件から求めた値）。
  - 本文に `<s>` `</s>` `<pad>` などの文字列があるとトークンとして解釈されるので、消してから渡す。
- **精度**: Ember では「動くが精度が足りない」扱いで未完成（`docs/MOBILE_FEATURE_PARITY.md`）。ただし対象は 5ch の書き込みで、RSS のタイトルや概要より崩れた文章。

### 判定モデルの候補（手順 6・9 で共通）

手順 6 と 9 では、次の4つを同じフィクスチャで並べる。

| モデル | 動かし方 | 状況 |
|---|---|---|
| **LiquidAI `d1-omni-600M`** | llama.rn の `decide()` | 第一候補（`MOBILE_ON_DEVICE_AI_PLAN.md` 機能7 の 843 行目〜）。600M の LFM2 系で、通れば Qwen3.5 2B（1.28GB）のダウンロードが要らなくなる |
| **LiquidAI `d1-2B`** | llama.rn の `decide()` | 600M の精度が足りないときの次の候補。これまでの記録にあるのは d1-3B だけで、2B は未調査 |
| `bge-m3-zeroshot-v2.0` | `ctx.parallel.rerank()`（上の Ember の先例） | 0.44GB。日本語の精度は未知数 |
| Qwen3.5 2B | 従来方式（`llama/judge.js`） | 基準。iPhone 13 mini で 12 件中 10 件、530ms/件（2026-09-21） |

- **d1 で確かめること**:
  - `https://huggingface.co/LiquidAI/d1-omni-600M` と `https://huggingface.co/LiquidAI/d1-2B` に GGUF があるか、ファイル名とサイズを `curl -sIL` で確かめる。無ければ変換が要るので、その時点で止めて報告する。
  - llama.rn rc.12 の `decide()` で、d1 にどの readout を使うか、`initLlama` に何を渡すか（embedding モードか）をリリースノートと型定義で確かめる。embedding モードなら `completion()` が使えず、要約・翻訳とコンテキストを共用できない。
  - `decide()` は上流で iOS 実機の確認がされていない（#408）。シミュレーターで動いても、実機は別に確かめる。
- **既知のクラッシュ**: rc.8 で、判定ベンチの completion 中にネイティブクラッシュが起き、ベンチ画面の判定は `apps/mobile/src/scenes/profile/Benchmark.js:43` の `SHOW_SEMIF_JUDGE = false` で隠してある（`BRUSHUP_PLAN.md:338`）。rc.12 に上げたらこれを `true` にして、まず Qwen3.5 2B が落ちずに走るかを確かめる。落ちる場合は、シミュレーターのクラッシュログを取って原因を調べる。

### 6. `bge-m3-zeroshot` で「関心に当てはまるか」を判定する

- **用途**: #25（自然言語ハイライト）と、その延長の「書いた関心に当てはまる記事に印」。関心を仮説、記事を前提にして、当てはまる確率を読む。
- **比べる相手**: 上の表の4つ（d1-omni-600M、d1-2B、bge-m3-zeroshot、Qwen3.5 2B）。bge-m3-zeroshot は 0.44GB で、3つ目のモデルのダウンロードを軽くできる。
- **やること**:
  - `llama/models.js` にモデルを足し、`runWithLlamaRn` で上の設定で読み込めるようにする。`completion()` は使えないので、要約や翻訳とはコンテキストを共用しない。
  - 判定ベンチに、FeedOwn 向けのフィクスチャを足す。関心は平叙文（例「この記事はローカルLLMの話題である。」）。記事はタイトルと概要。当てはまる例と当てはまらない例を半々で 20 件程度。
  - 既存の SemIf のフィクスチャ（政治の罵倒）も同じように流して、Qwen3.5 2B と並べる。
- **見ること**: 正解数、1件あたりの時間、確率の広がり（基準値を立てられるか）。

### 7. bge-m3 の埋め込みで「好きな記事に近い新着」に印を付ける

- **用途**: 関心を書かずに済ませる案。お気に入りとあとで読む（#28）の記事を好みとし、新着のうち好みに近いものに印を付ける。#17（意味検索）の下調べも兼ねる。
- **モデル**: 埋め込み専用の `gpustack/bge-m3-GGUF`（Q4_K_M）。`bge-m3-zeroshot` とは別物。ファイル名とサイズは未確認なので、`curl -sIL` で確かめる。
  - 読み込みは `embedding: true` と CLS プーリング（Ember のデスクトップ版の検証では `bert.pooling_type=2`）。出力は 1024 次元。
  - 小さい多言語の埋め込みモデル（`multilingual-e5-small` など）の GGUF は、Ember の調査でトークナイザが壊れているか読み込めなかった。候補にしない。
- **Ember のデスクトップ版で分かっていること**:
  - 近さの値が 0.37〜0.67 に詰まり、決め打ちの基準値は立たない。上位 k 件の順位でしか使えない。
  - 特定の文章がどのクエリでも上位に来る（hubness）。
- **やること**:
  - お気に入り役の記事 10 件と、新着役の記事 50 件のフィクスチャを用意する。新着のうち、どれが「好みに近い」かを先に決めておく。
  - 好みとの近さで新着を並べ、上位 10% に正解がどれだけ入るかを見る。
  - hubness の対策として、その日の新着全体の平均ベクトルを引いてから近さを測る方法も試し、効くかを比べる。
  - 1件あたりの時間を測る。目安は数十ミリ秒。
- **見ること**: 上位に正解が入る割合、毎回上位に来てしまう記事があるか、平均を引く対策の効果、速度。

## 追加の確認: 生成と判定の使い道（2026-12-04 追加）

`BRUSHUP_PLAN.md` の #29（今日のまとめ）と #30（記事チャットのガード）の着手判断に使う。

### 8. 「今日のまとめ」のプロンプトを流す

- 手順 3 で LFM3 をベンチに足したら、同じ画面で「直近 30 件の記事のタイトルと概要を渡し、話題ごとに数行でまとめて」というプロンプトも流す。
- LFM3-1.7B（llama.rn）と LFM2.5 1.2B（executorch）で同じ入力を比べる。
- 余力があれば、先に判定（`choice`）で話題ラベルに分けてから話題ごとにまとめる方式も試し、一度に頼む方式と比べる。
- **見ること**: 話題の分け方が妥当か、存在しない記事や記事に無いことを書いていないか、入力が長いときの速さ（最初の1文字まで、全体の時間）。

### 9. 記事チャットのガードを判定ベンチで測る

- 記事（本文の先頭数千文字）と質問の組を 20 件程度用意する。答えが記事にある質問と、無い質問を半々にする。無い質問は、記事の話題に近いが本文に書かれていないものにする（遠すぎる質問は簡単すぎる）。
- 手順 6 と同じく、上の表の4つ（d1-omni-600M、d1-2B、bge-m3-zeroshot、Qwen3.5 2B）で並べる。
- **見ること**: 正解数、特に「書いてあるのに無いと言う」誤りの数（これが多いと普通の質問まで断ってしまう）、1件あたりの時間、確率の広がり。

## シミュレーターの制約（必ず書き添える）

- dev client は `development-simulator` プロファイルで作る（`eas.json:22`）。
  - `cd apps/mobile && eas build --profile development-simulator --platform ios --local`
  - シミュレーター用は署名しないので、`build-ios-local.sh` は使わない（スクリプト冒頭のコメントにもそう書いてある）。
- シミュレーターは Mac のメモリと GPU で動く。**速度と、iPhone 13 mini（4GB）でメモリ不足になるかどうかは測れない**。
  - シミュレーターで分かるのは「読み込めて、正しく答えるか」まで。
  - メモリの目安は `llama/models.js:14` のコメントにある。4GB 端末で安全に載るモデルの重みは約1.8GB まで。LFM3 Q4_K_M（約1GB）は計算上は収まるが、`n_ctx` を上げると作業用のメモリ（KVキャッシュ）が増える。
- 本番に組み込むと決めたら、その前に実機で確かめる。preview ビルドを実機に入れて、ベンチ画面で測る。

## リリースする場合

- iOS と Android とも、ローカルでビルドする（`docs/commands.txt` の下のほう）。
  - `./apps/mobile/scripts/build-ios-local.sh`
  - `./apps/mobile/scripts/build-android-local.sh`
  - 出来たものは `out_mobile/` に置かれる。`eas submit --path` で提出する。
- llama.rn を上げただけでも、ネイティブが変わるのでストア更新になる。ベンチ画面だけの変更なら、急いで出す必要はない。次の機能と一緒に出せばよい。
- ビルドと提出の前にユーザーに確認する。

## 決めて欲しい点

- **本番に使うか**: 次の2つを満たせば、まず「今日のまとめ」（#29、手順 8）に使い、その先で全体チャットの段階 A に広げる。満たさなければ、ベンチの記録だけ残して終える。
  - LFM3 が LFM2.5 1.2B より明らかに賢い。
  - 長い入力を渡しても、実用的な速さで答える。
- **rc.12 のまま出すか**: llama.rn 0.13.0 の安定版を待つか、RC のまま出すか。
- **#25・#30 の判定にどのモデルを使うか**: 4つのうち、Qwen3.5 2B と同程度以上に当たる中で一番軽いものを選ぶ。d1 が実機で動くなら `decide()` に寄せ、`llama/judge.js` は捨てる。
- **埋め込みの印を作るか**: 上位 10% に正解が十分入るなら、#17 と一緒に `BRUSHUP_PLAN.md` に項目を立てる。
- **今日のまとめ（#29）を作るか**: 作り話がほぼ無く、まとめとして読めるなら作る。出来が悪ければ全体チャットも見送る。
- **記事チャットのガード（#30）を入れるか**: 書いてあるのに無いと言う誤りが少なければ入れる。ランタイムは #25 と同じものにする。

## 後続（今回はやらない）

- **全体チャット（段階 A）**: 直近の記事のタイトルと概要を渡して答えるチャット。今の記事チャットの画面を使い回す。いきなり作らず、質問を固定した「今日のまとめ」（`BRUSHUP_PLAN.md` の #29）から始めて広げる方針。
- **段階 B / C**: 選んだ記事の本文を読む（B）、#17 の意味検索で関係する記事を選ぶ（C）。
- **ウェブ検索**: 検索APIの費用がかかり、「AIは端末内で完結する」という方針から外れるので、やらない。
