# Mac セッションへの引継ぎ: LFM3-1.7B を llama.rn で動かす

**作成日**: 2026-11-30（Windows セッション）

このファイルは、着手に必要な事実と決めて欲しい点をまとめたもの。終わったら削除する。前回の引継ぎ（#27 新着通知）は 1.0.16 と 1.0.17 で完了済みなので、内容を置き換えた。

## 目的

Liquid AI の LFM3-1.7B（2026-10-27 公開）が FeedOwn の端末内AIで使えるかを確かめる。

使い道の候補は、記事全体を相手にするチャット（下の「後続」）。直近の記事一覧を長い入力として渡す使い方で、LFM3 は入力を最大256Kトークン受け付け、4bit量子化で約1GBと小さい。

今回は **動くか、速度とメモリ、答えの質を測るところまで**。本番の機能に組み込むかは、その結果を見て決める。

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

- **本番に使うか**: 次の2つを満たせば、全体チャットの段階 A に使う。満たさなければ、ベンチの記録だけ残して終える。
  - LFM3 が LFM2.5 1.2B より明らかに賢い。
  - 長い入力を渡しても、実用的な速さで答える。
- **rc.12 のまま出すか**: llama.rn 0.13.0 の安定版を待つか、RC のまま出すか。

## 後続（今回はやらない）

- **全体チャット（段階 A）**: 直近の記事のタイトルと概要を渡して答えるチャット。今の記事チャットの画面を使い回す。`BRUSHUP_PLAN.md` にはまだ項目がない。
- **段階 B / C**: 選んだ記事の本文を読む（B）、#17 の意味検索で関係する記事を選ぶ（C）。
- **ウェブ検索**: 検索APIの費用がかかり、「AIは端末内で完結する」という方針から外れるので、やらない。
