# FeedOwn

**あなたのフィード、あなたのデータ**

Supabase と Cloudflare を使用したセルフホスト型 RSS リーダー

[English](README.md) | 日本語

## 特徴

- 📱 **クロスプラットフォーム**: Web (React) とモバイル (Expo)
- 🔒 **セルフホスト**: データはあなたの Supabase アカウントに保存されます
- ⚡ **サーバーレス**: Cloudflare Pages によりインフラコストゼロ
- 🌐 **オフラインファースト**: インターネットなしで記事を読める
- 🤖 **オンデバイス AI**（モバイル）: 記事の要約・複数視点での要約・信号分離・チャット・要約の読み上げ（TTS）・翻訳を、すべて端末内で実行（llama.rn / ExecuTorch）。クラウドの AI サービスには一切送信されません。
  - **今日のまとめ**: 直近の記事を話題ごとに分け、話題ごとに数行で要約
  - **話題ハイライト**: 最大 3 つの話題（自分のフィードから AI が挙げた候補も選べる）に当てはまる記事にチップを表示
  - **For you**: お気に入りに近い新着記事に印を表示
  - **チャットの回答チェック**（任意）: 答えが記事に無いときは、作らずにそう答える
  - **モデルベンチマーク**: ダウンロードしたモデルが自分の端末でどの速さで動くかを確認
- 🕒 **あとで読む**（モバイル）: 既読にしつつ Later タブに残し、開くか期限が来るまで置いておける
- 🔔 **バックグラウンド更新**（モバイル）: アプリを開いていない間にフィードを更新し、新着記事が設定した件数に達したらローカル通知でお知らせ（オプション）。
- 🎨 **モダンな UI**: クリーンでレスポンシブなデザイン

## 技術スタック

- **フロントエンド**: Vite + React (Web)、Expo + React Native (Mobile)
- **バックエンド**: Cloudflare Pages Functions
- **データベース**: Supabase PostgreSQL
- **認証**: Supabase Auth

## クイックスタート

### 前提条件

- Node.js 22.19.0+
- Yarn 1.22+
- Supabase アカウント
- Cloudflare アカウント

### インストール

```bash
# リポジトリをクローン
git clone https://github.com/kiyohken2000/feedown.git
cd feedown

# 依存関係をインストール
yarn install

# 環境変数をコピー
cp .env.example .env.shared

# Supabase と Cloudflare の認証情報で .env.shared を編集
# その後アプリに同期
yarn sync-envs
```

### 開発

```bash
# Web アプリを起動
yarn dev:web

# モバイルアプリを起動
yarn dev:mobile
```

### ビルド

```bash
# Web アプリをビルド
yarn build:web
```

### デプロイ

#### Cloudflare Pages へのデプロイ

```bash
# リポジトリのルートからビルドとデプロイ
npm run build --workspace=apps/web
npx wrangler pages deploy
```

**重要**: `wrangler pages deploy` は必ずリポジトリのルートから、**パス引数を付けずに**実行してください。`wrangler.toml` に `pages_build_output_dir = "apps/web/dist"` が設定されているため静的アセットは自動的に取り込まれ、同時に `functions/` フォルダも含まれます。パス引数（例: `apps/web/dist`）を付けると `functions/` が除外され、全 API エンドポイントが 405 になります。

## プロジェクト構成

```
feedown/
├── apps/
│   ├── web/              # Vite + React
│   └── mobile/           # Expo + React Native
├── packages/
│   └── shared/           # 共有の型とユーティリティ
├── functions/            # Cloudflare Pages Functions (API)
└── docs/                 # ドキュメント
```

## ドキュメント

- [セットアップガイド](docs/SETUP.md)
- [API ドキュメント](docs/API.md)
- [アーキテクチャ](docs/DESIGN.md)

## ライセンス

MIT License - [LICENSE](LICENSE) を参照してください

## コントリビューション

コントリビューションを歓迎します！まずはコントリビューションガイドラインをお読みください。
