# llama.rn 移行 — リリース後の実行計画

> **完了済み（2026-05-30）**: #349 は npm 0.12.4 で公開され、本計画のフェーズ A〜F は実行済み。最終判断は末尾の「修正された最終判断: 部分採用（翻訳のみ llama.rn + Hy-MT2）」。実装はモバイル 1.0.13 で出荷（実装計画の旧 `docs/ai-translation-rework-plan.md` は削除済みで、git 履歴に残っている）。以下のフェーズ A〜F は当時の記録。

> **現状（2026-12-05）**: llama.rn は 0.13.0-rc.13。汎用 LLM に LFM3 1.7B（llama.rn）を足し、executorch のモデルと同じように選べるようにした。判定は d1 2B（`decide()`）、埋め込みは bge-m3。モバイル 1.0.18 として出荷済み（2026-12-05）。経緯は末尾の「フェーズ G」以降と「1.0.18 に入れたもの」。

PR [#349](https://github.com/mybigday/llama.rn/pull/349) (iOS Metal embed fix) は **2026-05-25 に upstream `mybigday/llama.rn` へ merge 済み**。
ただし merge 時点の最新リリースは **v0.12.3 (2026-05-21)** で、#349 はまだ npm に出ていない。

このドキュメントは「#349 を含む npm リリースが出た後」に実行する作業計画。リリースが出るまでは着手しない (git 参照での前倒しはしない方針)。

関連: `docs/MOBILE_ON_DEVICE_AI_PLAN.md` (executorch ベースの本体計画 / 現行 production)。#349 の draft 一式（旧 `docs/llama-rn-pr-drafts/`）はマージ済みのため削除した（git 履歴に残っている）。

---

## ゴール

**executorch (現行 Phase 1–6) → llama.rn (GGUF) へ全面移行すべきか** を、iOS / Android 両方の実機ベンチで判断する。

移行の動機 (変わらず):
- GGUF エコシステムの広さ (Gemma 4 E2B / 翻訳特化モデルなど、`.pte` に無いモデル)
- 量子化レベルの自由度 (1.25bit〜8bit)
- 新モデルへの追随速度

判断は **GO / NO-GO / 部分採用** の 3 択。executorch を捨てる前提ではなく、データで決める。

---

## トリガー条件 (これが満たされたら開始)

1. `npm view llama.rn version` が **v0.12.3 より新しい** (0.12.4 / 0.13.0 等) を返す
2. そのリリースの changelog / commit に **#349 (embed ggml-metal source) が含まれている** ことを確認
   - 確認できない場合は `npm view llama.rn@<新version> ...` で `cpp/ggml-metal/ggml-metal-embed.s` 同梱を確認するか、リリースの diff を見る

→ 両方満たすまで待機。出たか時々 `npm view llama.rn version` で確認するだけでよい。

---

## フェーズ A — PoC ブランチを npm 正式版へ戻す (≈30 分, iOS)

`poc/llama-rn-gemma4` は #349 検証時に `llama.rn` を local fork (`file:../../../llama.rn`) 参照にしている可能性がある。これを npm 版へ戻す。

1. `git checkout poc/llama-rn-gemma4`
2. `apps/mobile/package.json` の `llama.rn` を新リリースの固定バージョン (例 `"llama.rn": "0.12.4"`) に変更
3. `yarn install`
4. dev client 再ビルド (iOS, A15 実機 = iPhone 13 mini で検証)
   - `cd apps/mobile && eas build --profile development --platform ios` もしくは local prebuild → `expo run:ios --device`
5. Profile → Llama.rn PoC を開き、`enableNativeLog` ON

**期待**: ネイティブログに `using embedded metal library` が出て、#348 の `default.metallib not found … XPC_ERROR_CONNECTION_INTERRUPTED` が出ない。
→ ここで npm 版に fix が正しく入っていることを実機確認できる。出なければフェーズ B 以降に進まず、まず npm 版の問題を切り分ける。

---

## フェーズ B — iOS 機能 & 性能ベンチ (≈半日, A15 実機)

PoC の診断ツール (`apps/mobile/src/ai/llamaRnPoC.js`) をそのまま使う。揃っている関数:

| 関数 | 用途 |
|------|------|
| `enableNativeLog` / `disableNativeLog` | llama.cpp 内部ログ取得 |
| `probeBackends` | 利用可能 GPU backend 情報 |
| `probeModelInfo` | GGUF メタ情報 (init 前のファイル読めるか) |
| `downloadModel` | resumable DL + 進捗 |
| `verifyModelIntegrity` | サイズ / GGUF magic 検証 |
| `runBenchmark` | init → completion → release。`{ loadMs, generateMs, tokensPerSec, tokenCount, gpuLayersUsed }` を返す |
| `diagNativeModule` | ネイティブモジュールがリンクされているか |

検証対象モデル (`POC_MODELS`):
- **Qwen3 0.6B Q4_K_M** (~460MB) — sanity。まずこれが通ること
- **Gemma 4 E2B-it Q4_K_M** (~3.11GB, multimodal) — PoC 本命。A15 のメモリ working-set 上限に当たる可能性は既知 (これは #349 とは別問題)

取る数値 (各モデル):
1. **load 時間** (`loadMs`) — モデルファイル → 推論可能まで
2. **生成速度** (`tokensPerSec`) — 固定プロンプト (`BENCH_MESSAGES`) での tok/s
3. **GPU offload** (`gpuLayersUsed`) — Metal に何層乗ったか
4. **メモリ** — Xcode Instruments か実機の挙動 (OOM / kill されないか)
5. **要約品質** — `BENCH_MESSAGES` の日本語 2 文要約が実用レベルか (主観評価でよい)

**iOS 合格ライン (暫定)**:
- Qwen3 0.6B が A15 で確実に load + 生成できる
- tok/s が executorch の Qwen3 / LFM2.5 と比較して許容範囲 (大幅に遅くない)
- Gemma 4 E2B が load できるか、できないならメモリ要件を明文化 (= 対応端末を絞る判断材料)

---

## フェーズ C — Android 実機検証 (≈半日〜1 日, Android 実機)

**重要**: Android は #348 と等価な「source 同梱漏れ」バグは持たない。OpenCL kernel は llama.rn ビルド時に `embed_kernel.py` + `-DLM_GGML_OPENCL_EMBED_KERNELS` で `.so` に焼き込み済み。よって #349 のような fix は不要。

ただし **別軸の GPU リスクがある** ため、実機検証は必須:
- upstream issue [#229](https://github.com/mybigday/llama.rn/issues/229) — Adreno 740 (Snapdragon 8 Gen 2 / Galaxy S23 Ultra) で OpenCL backend が context init 中に SIGABRT。`cache_type_k/v: "q8_0"` が疑われている
- 回避策候補: KV cache を `f16` にする / `n_gpu_layers: 0` で CPU only に落とす

検証手順:
1. PoC ブランチで Android dev client ビルド
2. 手元の Android 実機 (GPU チップを記録: Adreno / Mali / Xclipse) で同じ `runBenchmark` を実行
3. **まず OpenCL (`n_gpu_layers > 0`) で #229 系の crash が出ないか確認**
   - 出る場合: KV cache を `f16` に変えて再試行 → それでもダメなら CPU only での tok/s を記録
4. iOS と同じく load 時間 / tok/s / メモリ / 要約品質を取る

**Android 合格ライン (暫定)**:
- 少なくとも CPU path で安定動作 (crash しない)
- GPU path が手元の実機で動くなら tok/s を記録、動かないなら「GPU は端末依存」と明記
- crash する場合、それが回避可能 (cache type / gpu layers) か、ブロッカーかを切り分け

---

## フェーズ D — executorch との横並び比較 (≈半日)

現行 production (executorch Phase 1–6) と llama.rn を同条件で並べる。比較表を作る:

| 項目 | executorch (現行) | llama.rn (候補) |
|------|------------------|-----------------|
| iOS load 時間 | | |
| iOS tok/s | | |
| Android load 時間 | | |
| Android tok/s | | |
| メモリピーク | | |
| 対応モデル数 / 入手性 | `.pte` のみ | GGUF 全般 |
| 量子化の自由度 | 限定的 | 1.25–8bit |
| iOS 安定性 | 実績あり (Phase 1–6 稼働) | #349 後に要実績 |
| Android 安定性 | 実績あり | #229 系リスク |
| multimodal | △ | ○ (Gemma 4) |
| 実装移行コスト | 0 (現状維持) | `src/ai/` 全面書き換え |

executorch 側の数値は現行アプリ (本体ブランチ) で同じプロンプトを流して取る。

---

## GO / NO-GO 判断マトリクス

フェーズ B–D の結果で決める。

**GO (全面移行)** の条件:
- iOS / Android 両方で安定動作 (crash 無し or 回避策が許容範囲)
- tok/s・load が executorch と同等以上、または「GGUF の選択肢の広さ」がその差を上回る価値がある
- Gemma 4 などの GGUF only モデルに実利用価値が見えている

**部分採用** の条件:
- iOS は良好だが Android に #229 系ブロッカーが残る → iOS だけ llama.rn、Android は executorch 継続 (2 バックエンド保持はコスト高なので慎重に)
- あるいは特定モデル用途 (翻訳特化 GGUF 等) のみ llama.rn を追加し、要約は executorch 維持

**NO-GO (executorch 継続)** の条件:
- 性能が executorch に明確に劣る
- Android crash が回避不能
- GGUF の自由度が現行ユーザー体験に具体的メリットを生まない

→ 判断は「GGUF で何ができるようになるか」が「2 バックエンド分の保守コスト or 全面書き換えコスト」に見合うかで決める。データが出るまで結論を出さない。

---

## GO になった場合の移行スコープ (概要のみ、詳細は別途)

`docs/MOBILE_ON_DEVICE_AI_PLAN.md` の executorch 実装 (`src/ai/`, `AiContext`, `useArticleAi` 等) を llama.rn API へ置換:
- `useLLM` (executorch) → llama.rn の `initLlama` / `ctx.completion` ベースのフックへ
- モデル定義 (`models.js`) を `.pte` 定数から GGUF URL + ローカルパス管理へ
- ダウンロード/キャッシュ層は PoC の `downloadModel` (resumable) が流用可能
- Phase 1–6 の機能 (要約 / signal 分離 / chat / TTS / 翻訳) を順次移植。TTS は executorch 非依存なので影響小

移行は機能単位で段階的に。一気に全部切り替えない。

---

## リスク / open questions

- **npm リリースに #349 が確実に入るか** — merge されても次リリースでスキップされる可能性は低いが、trigger 条件 2 で必ず確認する
- **Gemma 4 E2B の A15 メモリ** — #349 とは独立した working-set 上限問題。load できないなら対応端末を絞るか軽量モデルにする
- **Android #229** — 手元の実機が Adreno でないなら再現しない可能性。逆に再現しても回避策が効くか未確認
- **flag-gating** — #349 は embed path を unconditional にした。maintainer が後で env flag 化したら podspec/CMake の挙動が変わる可能性 (リリース版で要確認)
- **2 バックエンド保守** — 部分採用は魅力的に見えるが executorch + llama.rn 両持ちは保守コストが倍。安易に選ばない

---

## チェックリスト (リリース検知後に上から実行)

- [x] `npm view llama.rn version` が v0.12.3 超え、かつ #349 含有を確認 → **0.12.4 (2026-05-25)、embed.s 同梱を確認**
- [x] フェーズ A: PoC を npm 版に戻して iOS A15 で embed ログ確認 → **`using embedded metal library` 確認**
- [x] フェーズ B: iOS で Qwen3 0.6B / Gemma 4 E2B のベンチ取得 → **Qwen3 37.6 tok/s、Gemma は OOM**
- [ ] フェーズ C: Android 実機で同ベンチ + #229 系 crash 有無 → **未実施 (下記の判断により優先度低)**
- [x] フェーズ D: executorch と横並び比較表を埋める → **executorch 44.0 tok/s > llama 37.6**
- [x] GO / NO-GO / 部分採用を判断、結論をこのドキュメント末尾に追記 → **下記**

---

## 実行結果と最終判断 (2026-05-25)

`poc/llama-rn-gemma4` を `llama.rn@0.12.4` に pin、**EAS development build を Windows からクラウド投入**して iPhone 13 mini (A15, iOS 26.5) で検証した。

### 実測値 (iOS A15/4GB, Qwen3 0.6B, 同一プロンプト・同一サンプリング)

| 指標 | llama.rn Q4_K_M | executorch quantized |
|------|----------------|----------------------|
| **tok/s** | 37.6 | **44.0** (≈17%速い) |
| generateMs | 6782 | 4088 |
| loadMs | 879 (Metal キャッシュ後 warm) | 12616 (DL 後 cold、比較不可) |

### 主要な発見

1. **#349 は 0.12.4 で実機動作する**。`using embedded metal library` が出て A15 でロード可能になった。ただし **cold Metal compile が初回のみ flaky** — `[device newLibraryWithSource:]` の実行時シェーダコンパイルが XPC 経由で、初回は ~13秒かつ `XPC_ERROR_CONNECTION_INTERRUPTED` で中断することがある。**一度通れば OS がキャッシュ**して以降 52ms で安定。production としては「初回起動で失敗→リトライ/再起動」が起こりうる弱点。本筋の堅牢化は precompiled `default.metallib` 同梱 (= #252 が捨てた方式)。

2. **Gemma 4 E2B は 4GB iPhone に載らない (OOM 確定)**。Q4_K_M (3.11GB) / Q3_K_M (2.54GB) / UD-Q2_K_XL (2.40GB) すべて jetsam kill。Q3/Q2 は GPU working-set 内に収まるのにクラッシュ = プロセス全体メモリの壁。executorch の同居を外しても確保数字は不変だったので **backend 非依存・端末 RAM の物理的な壁**。→ 移行の主動機だった「multimodal GGUF を on-device」は 4GB 端末では実現不可。

3. **同じ小型モデルで executorch の方が速い** (44.0 vs 37.6 tok/s)。

### 判断: **NO-GO (executorch 継続)**

- 速度で executorch が上 + 現行 production で実績あり + 移行コスト0
- llama.rn は cold compile flakiness を新たに抱える
- GGUF の目玉 (Gemma 4 E2B 等の大型/multimodal) は対象端末 (4GB) で動かず、移行の主動機が消えた
- フェーズ C (Android #229) は未実施だが、iOS がこの結論かつ executorch は Android も実績ありのため、全面移行を覆す材料にはなりにくい → 優先度を下げて保留

**llama.rn / GGUF の残る使い所**: executorch に無い特定 GGUF only モデル (翻訳特化等) がどうしても必要になった将来、選択肢として `poc/llama-rn-gemma4` ブランチを温存する。今すぐ全面移行する理由はない。

**upstream 貢献の価値**: #348/#349 で A15 の GGUF ロードを「動く」ところまで到達させ merge もされた。移行は見送るが、この成果自体は無駄ではない。

---

## 追加検証: 翻訳特化モデル (フェーズ E, 2026-05-30)

「全面移行 NO-GO」後の残課題「特定 GGUF only モデルが要るか?」を、**翻訳機能**でだけ検証した。現行の翻訳パス (`useArticleTranslation` + LFM2.5 1.2B + `buildTranslationMessages`) は本文を 2500 字に切り詰めて 1 回の LLM 呼び出しで処理しており、長文記事で品質が落ちる。

### 検証対象: Tencent **Hy-MT2 1.8B Q4_K_M** (1.13GB, 33 言語の "fast-thinking" 翻訳特化 GGUF)

- 公式テンプレ (system 無し / 単一 user turn / `**only output the translated result**` ガード)
- 推奨サンプリング (temp 0.7, top_p 0.6, top_k 20, rep_penalty 1.05)
- 同一 EN 記事 (`BENCH_TRANSLATE_SOURCE`, iOS 27 発表記事, ~1.1k 字) で LFM2.5 1.2B と並べた

### 結果 (iPhone 13 mini, A15/4GB)

| モデル | サイズ | loadMs | tok/s | 翻訳品質 |
|--------|--------|--------|-------|----------|
| Hy-MT2 1.8B Q4_K_M (llama.rn) | 1.13GB | ~2300 | 20.7 | **段落構造を保持、情報欠落なし、自然な日本語** |
| LFM2.5 1.2B (executorch, 現行) | ~700MB | - | - | **段落を圧縮、情報欠落あり、JSON ガードで歪む** |

- **GPU working-set**: Hy-MT2 Q4 は 1.13GB で A15 の 2863MB 内に十分収まる (Gemma 4 のような RAM 壁問題なし)
- **2-bit / 1.25-bit Hy-MT2 GGUF は使用不可**: AngelSlim STQ kernel が unmerged llama.cpp PR #19357 依存、現行 llama.rn では tensor offset エラー
- → Q4_K_M / Q6_K (標準 quant) が現実的な選択肢

### 追加検証: 汎用 LLM (フェーズ F, 2026-05-30)

「翻訳以外も llama.rn にする価値があるか?」を、同じ要約プロンプト (`BENCH_MESSAGES`, 2 文要約) で比較。

| モデル | サイズ | loadMs | tok/s | 出力 |
|--------|--------|--------|-------|------|
| Gemma 3 1B-IT Q4_K_M (llama.rn) | 806MB | 1935 | 19.1 | 2 文 ✓ / release timing 欠落 |
| LFM2.5 1.2B (executorch, 現行) | ~700MB | 2923 | **29.8** | 3 文 / release timing 含む |

- **同じ A15 GPU で executorch が 55% 速い** (29.8 vs 19.1 tok/s)。同サイズ汎用モデル比較で決定的
- 出力品質は LFM2.5 のほうがむしろ豊か (Gemma は format 厳守だが内容で負け)
- → 汎用 LLM を llama.rn にする根拠はゼロ

### 修正された最終判断: **部分採用 (翻訳のみ llama.rn + Hy-MT2)**

| 機能 | バックエンド | モデル |
|------|------------|--------|
| 要約 / signal / chat / TTS | **executorch (現行維持)** | LFM2.5 1.2B |
| **翻訳のみ** | **llama.rn (新規追加)** | Hy-MT2 1.8B Q4_K_M |

- "2 バックエンド保守コスト" の懸念は残るが、**翻訳機能の品質ギャップが具体的で、執筆者用途の RSS リーダーとして無視できない大きさ** だったため許容
- 同居しないで動的ロード/アンロード (翻訳開始時に LFM2.5 をアンロード → Hy-MT2 ロード → 翻訳完了後に逆) で 4GB 端末の RAM 制約をクリアする方針
- 端末 RAM ベースのゲーティング (3.5GB/5.3GB/7.0GB tier、`Device.totalMemory` 検出) を `src/ai/llamaRnPoC.js` に実装済み。本実装でも流用する

**次の作業**: load/unload swap の本実装設計 → `docs/MOBILE_ON_DEVICE_AI_PLAN.md` の翻訳セクション (Phase 4) を Hy-MT2 + llama.rn 前提で書き直す。

## 追加検証: llama.rn 0.13.0-rc.13、LFM3、判定・埋め込みモデル (フェーズ G, 2026-12-04, シミュレーター)

引継ぎ書 `docs/HANDOFF_TO_MAC.md` の手順 1〜9（2026-12-05 に削除、git 履歴に残っている）。**iOS シミュレーター (iPhone 18 Pro, iOS 27.2, Mac のメモリ 24GB) で測った**。分かるのは「読み込めるか、正しく答えるか」まで。速度とメモリは実機と別物なので、下の ms や tok/s は同じ表の中の比較にだけ使う。executorch は Mac の CPU (XNNPACK) で動き、llama.rn はシミュレーターの GPU で動くので、**バックエンドをまたいだ速度の比較はできない**。

### 手順 1〜2: rc.8 → rc.13

- rc.12 ではなく **rc.13 (2026-12-02)** に上げた。rc.13 には「停止位置で UTF-8 が途中で切れると無限ループする」修正 (#439) が入っていて、日本語の出力に効く。同梱の llama.cpp は b12887 (LFM3 の要件 b11960 以上)
- rc.9〜rc.13 のリリースノートに壊れる変更は無い。追加は `decide()` (判定モデル)、`video_url`、TTS の作り直しなど
- dev client を作り直した (`eas build --profile development-simulator --platform ios --local`)
- **翻訳 (Hy-MT2)**: 3 本とも正しい日本語を返し、終了トークンで止まった
- **判定ベンチ (Qwen3.5 2B)**: rc.8 で落ちていた completion が、52 件すべて落ちずに走った。政治の罵倒 12 件は 10/12 で、2026-09-21 の iPhone 13 mini と同じ。`SHOW_SEMIF_JUDGE` は外し、ベンチ画面に戻した。**rc.8 のクラッシュは実機で起きていたので、実機でも確かめる**

### 手順 3〜5, 8: LFM3 1.7B (llama.rn) と LFM2.5 1.2B (executorch)

- `LFM3-1.7B-Q4_K_M.gguf` (1,099,627,808 バイト) は読み込めた (`lfm3 1.7B Q4_K - Medium`)。`unknown model architecture` は出ない
- サンプリングはモデルカードの推奨 (temperature 0.1, top_k 50, repeat penalty 1.1)。チャットテンプレートが効いて、どのプロンプトも終了トークン (`stopped eos`) で止まった。`stop` に `<|im_end|>` も足したが、無くても止まる
- 英語の要約 3 本 (既存ベンチのプロンプト): 指定した文の数を守り、内容も正しい
- 記事 30 件 (約 2,000 字、1,309 トークン) を `n_ctx` 8192 で渡せた

| プロンプト | LFM3 1.7B (llama.rn) | LFM2.5 1.2B (executorch) |
|---|---|---|
| 一覧から EV の記事を探す (正解 7, 19) | **7 と 19 だけを正しく挙げた** | 30 件すべてをそのまま書き写した (指示に従えていない) |
| 今日のまとめ (話題ごとに 2〜3 行) | 話題でまとめず、記事ごとに 1 行の要約を並べた。700 トークンの上限で 15 件目あたりで切れる。おおむね正確だが、「600万円台から」を「600万円台前半」「販売されることが予想されている」と言い換えた箇所がある | 話題でまとめず、短い見出しを 30 個並べただけ。18 番 (冬のボーナス) を「画像生成が数秒」と取り違えた |

- 長い入力の指示に従う力は **LFM3 が明らかに上**
- ただし、どちらも「話題ごとにまとめる」はできない。#29 は一度に頼む方式では無理で、ハンドオフの代案 (判定で話題に分けてから、話題ごとにまとめる) で作り直す必要がある
- 参考までにシミュレーターの値: LFM3 は最初の 1 文字まで約 42 秒 (1,309 トークンの入力)、出力 4〜5 tok/s。実機の値ではない

### 手順 6, 9: 「当てはまるか」の判定 (4 方式)

同じフィクスチャで比べた (`src/ai/llama/benchFixtures.js`)。政治の罵倒 12 件 (既存)、関心 20 件 (ローカルLLM / 宇宙開発、近い話題の「当てはまらない」を含む)、記事チャットのガード 20 件 (答えが記事にあるか、無い質問は記事と同じ話題)。p ≥ 0.5 を「当てはまる」とした。

| モデル | 方式 | サイズ | 政治 | 関心 | ガード | 計 | 見逃し | 誤検出 | ms/件 (シミュレーター) |
|---|---|---|---|---|---|---|---|---|---|
| **LFM d1 2B Q4_K_M** | `decide()` (`lfm3-d1`) | 1.10GB | 11/12 | 19/20 | **20/20** | **50/52** | 0 | 2 | 4,041 |
| Qwen3.5 2B Q4_K_M (基準) | SemIf | 1.28GB | 10/12 | 16/20 | 15/20 | 41/52 | 9 | 2 | 5,454 |
| LFM d1-omni 600M Q8_0 | `decide()` (`lfm2-d1-omni`) | 0.41GB | 8/12 | 15/20 | 15/20 | 38/52 | 6 | 8 | 1,091 |
| bge-m3-zeroshot v2.0 Q4_K_M | `parallel.rerank()` | 0.44GB | 11/12 | 14/20 | 11/20 | 36/52 | 15 | 1 | 729 |

- **d1 2B が一番よく当たる**。ガードの「書いてあるのに無いと言う」誤りは 0。52 件中 12 件の確率が 0/1 に張り付くが、外したのは境界の 2 件だけ
- d1-omni 600M は軽くて速いが、Qwen3.5 2B に届かない。誤検出が多い (8 件)
- Qwen3.5 2B は当たっている「当てはまる」でも p が 0.5〜0.7 に集まっていて、基準値の余裕が小さい
- bge-m3-zeroshot は政治と宇宙開発は当たるが、「ローカルLLM」の関心 5 件をすべて外し、ガードは 10 件中 9 件を見逃した。ガードは記事ごとに見ると「答えあり」のロジットのほうが高いが、1 つの基準値では分けられない
- d1 の読み込みは `initLlama` に `n_batch` / `n_ubatch` 4096 を渡すだけ (embedding モードではない)。`decide()` は completion と同じ ctx で動くが、completion のプロンプトキャッシュは捨てられる
- `GGUF` は公式にある: `LiquidAI/d1-omni-600M-GGUF` (Q4 版は無く Q8_0 が最小)、`LiquidAI/d1-2B-GGUF`
- d1 2B は LFM3 1.7B と同じ形式 (`lfm3`)。1 つのファイルで判定と文章生成の両方ができるか (`ctx.model.decision.textGeneration`) は未確認

### 手順 7: bge-m3 の埋め込みで「好きな記事に近い新着」

`gpustack/bge-m3-GGUF` の Q4_K_M (437,778,496 バイト)、CLS プーリング、1024 次元。お気に入り役 10 件、新着 50 件 (うち「好みに近い」10 件)。上位 10% = 5 件。

| 並べ方 | 上位 5 件の正解 | 正解 10 件の順位 | 近さの範囲 |
|---|---|---|---|
| お気に入りの平均ベクトルとの近さ | **5/5** | 1〜10 位 | 0.40〜0.73 |
| 同上、その日の平均を引く | 5/5 | 1〜10 位 | -0.29〜0.44 |
| 一番近いお気に入りとの近さ | 4/5 | 1〜10 位と 13 位 | 0.35〜0.72 |
| 同上、その日の平均を引く | 4/5 | 1〜10 位と 14 位 | -0.08〜0.54 |

- 平均ベクトルとの近さで並べるのが一番よい。「一番近いお気に入り」方式は量子コンピューターの記事が上位に入った
- お気に入り 10 件のうち 7 件で上位 5 件に入る記事 (n31、家庭用AIアシスタント) があった。これは正解の記事なので害は無いが、hubness の傾向はある。平均を引いても変わらなかった
- 近さの値は Ember と同じく幅が狭く、決め打ちの基準値は立たない。順位で使う
- **フィクスチャは自作で、話題がはっきり分かれている**。実際の記事 (同じサイトの似た記事が多い) では落ちるはずなので、本物のお気に入りで確かめてから判断する
- 1 件の埋め込みはシミュレーターで約 470ms

### まだ確かめていないこと (実機で)

- 速度とメモリ。特に LFM3 の `n_ctx` 8192 と d1 2B の `n_batch` 4096 が iPhone 13 mini (4GB) に載るか
- `decide()` が iOS 実機で動くか (上流 #408 で未確認)
- rc.8 で起きていた判定ベンチのクラッシュが rc.13 で直ったか
- 確認は preview ビルドを実機に入れ、ベンチ画面で行う。モデルはベンチ画面の「Bench-only models」からダウンロードする

### 決めることへの材料

- **LFM3 を本番に使うか**: 指示に従う力は LFM2.5 より明らかに上。ただし今日のまとめは今のプロンプトでは作れず、実機の速さも未知。実機の数字を見てから決める
- **#25・#30 の判定モデル**: d1 2B が Qwen3.5 2B より当たり、Qwen より軽い。d1-omni 600M と bge-m3-zeroshot は精度が足りない。d1 2B が実機で動けば、`decide()` に寄せて `llama/judge.js` を捨てられる
- **埋め込みの印**: フィクスチャでは十分に当たった。本物のお気に入りで確かめる価値がある
- **rc.13 のまま出すか**: 今のところ、rc.13 で壊れたものは見つかっていない

### 判断 (2026-12-04)

- **汎用 LLM に LFM3 1.7B (llama.rn) を使う**。まず今日のまとめ (#29) から。executorch の LFM2.5 からの置き換えの範囲は実機の数字を見て決める
- **#25・#30 の判定に d1 2B (`decide()`) を使う**。`llama/judge.js` (SemIf) は置き換える
- **llama.rn 0.13.0-rc.13 のまま出す**
- 埋め込みの印は保留 (本物のお気に入りで確かめてから)
- どれも本番に入れる前に、preview ビルドの実機で速度・メモリと `decide()` を確かめる

### ベンチマーク画面を 2 つに分けた (2026-12-04)

- **Model Benchmark（利用者向け）**: 自分の端末でどのモデルがどの速さで動くかを確かめる画面。Ember（`kiyohken2000/5ch-browser-template` の `AiBenchmark`）と同じ並び（端末 → 端末にあるモデルをチェック → 実行 / 停止 → 結果のコピー / 消去）。並ぶのはアプリが使うモデルで端末にあるものだけ（生成モデル、Hy-MT2、d1 2B、bge-m3）。モデルの用途で測るものが決まる: 生成は日本語の要約 1 本（読み込み・最初の文字まで・読む速さ・書く速さ）、翻訳は英文 1 段落、判定はガードの例題 20 件（1 件の時間と正解数）、埋め込みは記事 20 件（CPU、1 件の時間）。結果は 0〜100 の点数（Ember と同じ対数の式）と段階（Snappy / Practical / Slow / Too slow）。コード: `src/ai/benchmark.js`、`src/ai/benchmarkScore.js`、`src/scenes/profile/Benchmark.js`。
- **Benchmark Lab（調べる用）**: これまでのベンチ（候補モデルの DL、判定の 3 セットと内訳、今日のまとめのプロンプト、埋め込みの順位）。Model Benchmark のタイトルを長押しすると開く。preview ビルドでも開ける（実機の計測は preview ビルドで行うため、`__DEV__` では隠さない）。コード: `src/ai/lab/`、`src/scenes/profile/BenchmarkLab.js`。

### #29 今日のまとめ（2 段階）と全体チャット段階 A の検証 (2026-12-04, シミュレーター)

Lab に 2 つのテストを足して、LFM2.5 1.2B（executorch）と LFM3 1.7B（llama.rn）で同じ入力を流した。入力は今日のまとめと同じ記事 30 件（`benchFixtures.js` の `DIGEST_ARTICLES`）。

**1 段目: d1 2B で話題に分ける**（`choice`、固定の 12 話題 + 「どれにも当てはまらない」、`nOptionsMax` は 255）
- 30 件中、明らかな誤りは 2 件: 量子コンピューター → PC・ハードウェア（科学が正しい）、Proxmox の自宅ラボ → その他（PC か開発が近い）。新幹線 → 自動車、銀行の ATM 障害 → セキュリティ、Raspberry Pi の DNS → セキュリティは境界。
- スポーツ・天気・睡眠・美術は 12 話題に無いので「その他」に入り、まとめから外れる。今日のまとめに使うなら、話題の一覧にスポーツ・天気・暮らしなどを足す必要がある。
- シミュレーターで 1 件 約 6 秒（実機の値ではない）。

**2 段目: 話題ごとに、その記事だけを渡して 2〜3 行でまとめる**（11 話題）
- LFM3: 全話題で記事の内容を正しく拾った。作り話は見当たらない。ただし記事ごとに 1 文ずつ並べる形が多く、話題として 1 つにまとめる力は弱い。言い回しの崩れが 1 か所（「前作から5年ぶりの新作」の語順）。
- LFM2.5: 短く、話題としてまとめる形にはなる。ただし記事を落とす（自動車で新幹線、セキュリティで ATM 障害が抜けた）、同じことを 2 回書く、誤字（「同定」）がある。
- 一度に 30 件を頼む方式（フェーズ G）ではどちらも話題に分けられなかったので、2 段階にすると両方とも「話題ごとのまとめ」になる。

**全体チャット段階 A: 30 件の一覧に対する質問 4 つ**

| 質問 | LFM2.5 | LFM3 |
|---|---|---|
| 円相場の記事の内容 | 正しい（番号なし） | 正しい（番号 10 付き） |
| AI 関係のニュースをすべて | ✗ 1〜30 を全部挙げた | 2, 4, 6, 9 を正しく挙げ、11, 13 を「AI 直接の言及なし」と注記しながら挙げた。300 トークンの上限で途中まで |
| 週末の天気・交通への影響 | 正しい（番号なし） | 正しい（15）。前置きの推論が長い |
| W 杯本大会で日本は何位（一覧に無い） | ✗ 「4位になりました」と作った | ✓ 予選の記事だけだと確認して「一覧には書かれていません」 |

- 全体チャットは LFM2.5 では作れない（無いことを作る）。LFM3 なら土台にできる。ただし答えが冗長（考えた過程を書く）なので、プロンプトで簡潔にさせるか出力の長さを絞る必要がある。
- シミュレーターで LFM3 は 1,300 トークンの入力に最初の文字まで約 40 秒。実機の値が要る。

**判断の材料**
- #29 は 2 段階で作れる。話題分け（d1 2B）は記事が届いたときに裏で済ませておけば（#25 の仕組み）、ボタンを押したときは 2 段目だけで済む。まとめの質は LFM3 が上。
- 全体チャットは LFM3 前提。答えが無い質問を断れた点は良いが、冗長さの調整と実機の速さを見てから作るかを決める。
- 再現: Lab のテスト「Digest (2-step)」「Global chat」。

**Lab の不具合（2026-12-04 に修正）**: LFM2.5 と LFM3 の 2 つを選んで流すと、LFM2.5 だけ測って終わっていた。原因は 2 つ: 変数名を `raw` に変えたあとに `result?.cancelled` が残っていて例外になっていたこと、エンジンを切り替えたあとも古い `llm` を呼んでいたこと（`llmRef` で最新のフックを参照するように直した）。

### Gemma 4 E2B と LFM3 の比較 (2026-12-04, シミュレーター)

- executorch 版の Gemma 4 E2B（アプリの「Gemma 4 - E2B (experimental)」、iOS は MLX int4）はシミュレーターでは読み込めない（`Load method 'forward' failed`）。MLX は実機の Metal 前提のため。比較は llama.rn の GGUF（`unsloth/gemma-4-E2B-it-GGUF` の Q4_K_M、3.1GB）で行った。Lab に `Gemma 4 E2B Q4_K_M` を足した（8GB 以上の端末向け）。
- 同じ入力: 2 段階の今日のまとめ（d1 2B の話題分けは共通）と全体チャット段階 A。

| | LFM3 1.7B | Gemma 4 E2B |
|---|---|---|
| 2 段階のまとめ | 正確だが記事ごとに 1 文ずつ並べる | **話題として 1 つの文章にまとめる**。正確で、記事を落とさない |
| 円相場 | 正しい（10） | 正しい（10） |
| AI 関係をすべて | ✗ 番号を振り直して取り違え（野球を「除外」と書きつつ挙げる）、途中で切れる | 8 件すべて正しい（2, 4, 6, 9, 16, 17, 21, 27）。量子コンピューター（28）を余分に挙げた |
| 週末の天気・交通 | 正しい（15）。前置きが長い | 正しい（15）、簡潔 |
| W 杯本大会の順位（答えが無い） | ✓ 断れたが長い | ✓ 「記載はありません」と簡潔に断れた |
| 1,300 トークンの入力 | 毎回 約 40 秒（シミュレーター） | 1 問目 16 秒、2 問目以降は一覧の部分を使い回して 1 秒未満 |

- 質は Gemma 4 E2B が明らかに上。全体チャットにそのまま使える答え方をする。同じ一覧に続けて質問するときにプロンプトのキャッシュが効くのも全体チャット向き（LFM3 は毎回すべて読み直していた）。
- ただしファイルが 3.1GB で、4GB の端末（iPhone 13 mini）では以前の PoC でメモリ不足になった。使えるのは 8GB 以上の端末に限られる。
- 案: 全体チャットと今日のまとめは「8GB 以上なら Gemma 4 E2B、それ以外は LFM3」。executorch 版（MLX）と llama.rn 版のどちらを使うかは、実機で速度とメモリを比べて決める。

## 1.0.18 に入れたもの (2026-12-05 出荷)

| 用途 | モデル | ランタイム | 使う機能 |
|---|---|---|---|
| 文章生成 | LFM2.5 1.2B（既定）/ LFM3 1.7B / Gemma 4 E2B（8GB 以上） | executorch / llama.rn / executorch | 要約、シグナル、記事チャット、#29 のまとめ、#25 の話題の候補 |
| 翻訳 | Hy-MT2 1.8B | llama.rn | 翻訳 |
| 判定 | d1 2B Q4_K_M | llama.rn `decide()` | #25 話題ハイライト、#29 の話題分け、#30 チャットのガード |
| 埋め込み | bge-m3 Q4_K_M | llama.rn（CPU） | #32 For you |

- 生成モデルは `src/ai/models.js` の `engine` で分かれ、AiContext が選んだ方だけを読み込んで `llm` として渡す（`useLlamaRnLLM` は executorch のフックと同じ形）。
- 判定・翻訳・埋め込みは `runWithLlamaRn` で必要なときだけ読み込む。#25 の判定は「バックグラウンドのセッション」で、前面の処理（翻訳、ガード、まとめ）が始まると譲る。
- LFM3 は AI Settings で選べるが、既定は LFM2.5 のまま。既定を変えるかは実機の数字を見て決める。
- Gemma 4 E2B の GGUF は Lab の比較用だけ（本番のモデル一覧には入れていない）。

**まだ実機で確かめていないこと**（上の「まだ確かめていないこと」と同じ。出荷を優先したので出荷後に確かめる）: 速度とメモリ（特に 4GB 端末での LFM3 と d1 2B）、#30 の入れ替えで何秒増えるか。ストア版の Model Benchmark と、Lab（Model Benchmark のタイトルを長押し）で測れる。`decide()` が iOS 実機で動くことと 8GB 以上の端末の速度は、下の iPhone Air の計測で確かめた。

### iPhone Air での実測 (2026-12-05, ストア版 1.0.18)

ストア版の Model Benchmark（iPhone Air、iOS 27.2.1、RAM 11.5 GB）。6 モデルを 1 つずつ測った。メモリは Model Benchmark では出ないので測っていない。

| モデル | 用途 | スコア | 読み込み | 結果 |
|---|---|---|---|---|
| LFM2.5 1.2B（executorch） | 要約・チャット | 81 | 0.8 s | 要約 4.4 s、最初の 1 語 1.6 s、読む 403.7 tok/s、書く 55.5 tok/s |
| LFM3 1.7B（llama.rn） | 要約・チャット | 86 | 0.7 s | 要約 4.6 s、最初の 1 語 0.5 s、読む 1125.6 tok/s、書く 49.1 tok/s |
| Gemma 4 E2B（executorch、MLX） | 要約・チャット | 72 | 1.0 s | 要約 8.7 s、最初の 1 語 1.9 s、読む 306.2 tok/s、書く 29.6 tok/s |
| Hy-MT2 1.8B Q4_K_M | 翻訳 | 80 | 1.3 s | 翻訳 2.6 s、書く 47.7 tok/s |
| d1 2B Q4_K_M | 判定 | 87 | 1.5 s | 1 問 179 ms、20/20 正解 |
| bge-m3 Q4_K_M（CPU） | For you | 44（△ Slow） | 0.5 s | 1 件 190 ms |

- **`decide()` は iOS 実機で動く**。d1 2B の判定は 1 問 179 ms で、生成モデルの要約（4〜9 秒）よりずっと短い。#30 のガードで足される判定そのものは 0.2 秒ほど（入れ替えの時間は別で、まだ測っていない）。#29 で 30 件を分けても判定は約 5 秒。
- **LFM3 は LFM2.5 より最初の 1 語が早い**（1.6 s → 0.5 s、読む速さが約 2.8 倍）。書く速さは少し遅く（55.5 → 49.1 tok/s）、要約全体の時間はほぼ同じ。
- **Gemma 4 E2B は書く速さが LFM3 の約 6 割**。11.5 GB の端末では問題なく動く。
- LFM3 と Gemma 4 E2B は要約の前に「ニュースの一覧を 3 文で要約します。」と前置きを付け、`**太字**` の番号付きリストで書いた（ベンチのプレビューで確認）。アプリの要約画面で `**` がそのまま見えていないか、実機で確かめる。

**bge-m3 は CPU のままにする（2026-12-05 判断）**: GPU にすれば速くなるが、現状維持とした。

- 生成モデル以外の llama.rn のモデルは `runWithLlamaRn` を通り、GPU には大きなモデルを常に 1 つだけ載せる。始めるときに生成モデル（executorch でも llama.rn でも）を外し、終わったら戻す。priveat から持ってきた仕組みで、入れ替えを確実にするためのもの。2 つを同時に載せるためのものではない。
- 埋め込みだけは `runWithLlamaRn` を通さず、CPU で生成モデルと並行して動かしている。記事一覧を更新するたびに裏で動くので、GPU にすると毎回生成モデルを外すことになる（または同時に載せて 4 GB 端末で jetsam の危険がある）。
- GPU にするなら、#25 と同じ裏方セッション（`background: true`）に載せ、#25 との順番待ちを足せばよい。ただ、埋め込みは記事ごとに 1 回だけ作って保存するので、ユーザーが待つ場面は無い（新着 50 件でも裏で約 10 秒）。Android の llama.rn はほぼ CPU で動くので、効果は iOS だけ。得られるものが小さいので見送った。
- Model Benchmark の「△ Slow」は、画面で待つ処理と同じ基準で採点しているため。For you は裏で動くので、この表示ほど遅さの実害は無い。

**残っている小さな課題**
- **#29 のまとめ文が崩れる（次にやる）**: 実機のストア版で、生成モデルが指示の「(2〜3行)」を書き写す、「2025年12月現在のニュース要約：」のような前置きと誤った日付を作る、件数が多い話題で長くなる、記事に無いことを書く、が出た。プロンプトの見直し、出力の後処理、1 話題に渡す記事数の上限で直す。詳細は `BRUSHUP_PLAN.md` の 2026-12-05 セッション。
- Lab の「Bench-only models」の Delete で、本番が使うモデル（LFM3、d1 2B、bge-m3）のファイルも消せる。消す前に止めるか、本番のモデルは一覧から外す。
- #29 の話題分けは画面を開いたときに行う。記事一覧の表示中に裏で済ませれば、開いたときはまとめだけで済む。
- #25 の話題の候補は日本語以外では英語で出す（このままでよいと判断済み）。
