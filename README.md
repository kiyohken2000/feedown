# FeedOwn

**Own your feeds, own your data**

Self-hosted RSS reader powered by Supabase and Cloudflare.

English | [日本語](README.ja.md)

## Features

- 📱 **Cross-platform**: Web (React) and Mobile (Expo)
- 🔒 **Self-hosted**: Your data stays on your Supabase account
- ⚡ **Serverless**: Zero infrastructure costs with Cloudflare Pages
- 🔄 **Real-time**: Instant updates via Supabase Realtime
- 🌐 **Offline-first**: Read articles without internet
- 🤖 **On-device AI** (Mobile): Article summaries, multi-perspective takes, signal separation, chat, summary read-aloud (TTS), and translation — all run locally on your phone via llama.rn / ExecuTorch. Nothing is sent to a cloud AI service.
  - **Today's Digest**: the latest articles sorted into topics, each topic summarized in a few lines
  - **Topic highlights**: pick up to three topics (or ones the AI suggests from your feeds) and matching articles get a chip
  - **For you**: new articles close to your favorites get a mark
  - **Chat answer check** (optional): the chat says so when the answer is not in the article, instead of making one up
  - **Model Benchmark**: see how fast each downloaded model runs on your phone
- 🕒 **Read later** (Mobile): mark an article read but keep it in the Later tab until you open it or it expires
- 🔔 **Background refresh** (Mobile): Feeds refresh in the background, with an optional local notification when new articles reach a threshold you set.
- 🎨 **Modern UI**: Clean and responsive design with dark mode

## Tech Stack

- **Frontend**: Vite + React (Web), Expo + React Native (Mobile)
- **Backend**: Cloudflare Pages Functions
- **Database**: Supabase PostgreSQL
- **Auth**: Supabase Authentication
- **Real-time**: Supabase Realtime

## Quick Start

### Prerequisites

- Node.js 22.19.0+
- Yarn 1.22+
- Python 3.12.4+ (for managing recommended feeds)
- Supabase account
- Cloudflare account

### Installation

```bash
# Clone repository
git clone https://github.com/kiyohken2000/feedown.git
cd feedown

# Install dependencies
yarn install

# Copy environment variables
cp .env.example .env.shared

# Edit .env.shared with your Supabase and Cloudflare credentials
# Then sync to apps
yarn sync-envs
```

### Supabase Setup

1. Create a new Supabase project at [supabase.com](https://supabase.com)
2. Run the SQL schema in SQL Editor (see [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md))
3. Enable Row Level Security (RLS)
4. Copy your project URL and keys to `.env.shared`

### Development

```bash
# Start Web app
yarn dev:web

# Start Mobile app
yarn dev:mobile
```

### Build

```bash
# Build Web app
yarn build:web
```

### Deploy

#### Deploy to Cloudflare Pages

```bash
# Build and deploy from the repository root
npm run build --workspace=apps/web
npx wrangler pages deploy
```

**Important**: Run `wrangler pages deploy` from the repository root **with no path argument**. `wrangler.toml` sets `pages_build_output_dir = "apps/web/dist"`, so the static assets are picked up automatically while the `functions/` folder is still included. Passing a path (e.g. `apps/web/dist`) excludes `functions/`, and every API endpoint returns 405.

#### Set Environment Variables

In Cloudflare Pages dashboard, set these secrets:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

## Project Structure

```
feedown/
├── apps/
│   ├── web/              # Vite + React
│   └── mobile/           # Expo + React Native
├── packages/
│   └── shared/           # Shared types and utilities
├── functions/            # Cloudflare Pages Functions (API)
└── docs/                 # Documentation
```

## Documentation

- [Supabase Setup Guide](docs/SUPABASE_SETUP.md)
- [Architecture](docs/DESIGN.md)

## Environment Variables

### Frontend (.env.shared)
```env
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

### Backend (Cloudflare Pages secrets)
```env
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

## Free Tier Limits

| Service | Limit |
|---------|-------|
| Supabase Database | 500MB |
| Supabase Auth | 50,000 MAU |
| Supabase Realtime | 200 concurrent |
| Cloudflare Pages | Unlimited builds |

## License

MIT License - see [LICENSE](LICENSE)

## Contributing

Contributions are welcome! Please read our contributing guidelines first.
