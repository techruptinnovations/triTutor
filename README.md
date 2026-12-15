# TRI Tutor — Real-Time Voice-First AI Tutoring Platform

TRI Tutor turns private instructor recordings into structured, reviewed educational knowledge and teaches students interactively using real-time voice, a schema-validated teaching whiteboard, guided checks, and teacher escalation.

- **Full Instructor & Student Guide:** See [docs/USER_GUIDE.md](./docs/USER_GUIDE.md).
- **Production Deployment (Vercel + AWS EC2):** See [docs/DEPLOYMENT_VERCEL_AWS.md](./docs/DEPLOYMENT_VERCEL_AWS.md).

## Architecture
- **Web & API (`server.ts`, Next.js App Router):** Admin Portal (`/admin/*`), Student Portal (`/learn/*`), REST APIs (`/api/*`), and real-time classroom WebSocket (`/ws/classroom`).
- **Voice Transport:** WebRTC OpenAI Realtime ephemeral token credentials (`POST /api/voice/sessions/[id]/credentials`) with automatic fallback to Whisper STT + OpenAI TTS MP3 (`/api/voice/sessions/[id]/audio-turn`) and browser speech controls.
- **Worker (`worker/index.ts`):** Standalone BullMQ worker running FFprobe media inspection, FFmpeg audio extraction, Whisper timestamped transcription, FFmpeg scene-change frame sampling, Vision AI analysis, multimodal knowledge extraction, and `pgvector` embeddings.
- **Security:** Students never access source video endpoints or raw files. Only `approved` knowledge within the student's organization/topic scope is retrieved via `pgvector` + PostgreSQL FTS.

## Quick Start (Local Development)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start PostgreSQL (`pgvector`) + Redis:
   ```bash
   docker compose up -d postgres redis
   ```
3. Push schema, generate Prisma client, and seed demo users:
   ```bash
   npm run db:generate
   npm run db:push
   npm run db:seed
   ```
4. Run Web + WebSocket server and Worker in two terminals:
   ```bash
   npm run dev
   npm run worker
   ```
5. Run checks & production build:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

# Command to make a build
# npm i

# Install pgvector
# cd /tmp
# git clone --branch v0.8.7 https://github.com/pgvector/pgvector.git
# cd pgvector
# export PG_CONFIG=/Applications/Postgres.app/Contents/Versions/15/bin/pg_config
# make
# make install

# Start redis
# brew services start redis