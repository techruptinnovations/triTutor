# TRI Tutor — Deployment Guide (Frontend on Vercel + Backend on AWS EC2)

This guide walks through deploying **TRI Tutor** with:

- **Frontend** hosted on **Vercel** (Next.js App Router UI)
- **Backend** hosted on **AWS EC2** (Next.js API routes, WebSocket server on port `3001`, BullMQ + FFmpeg ingestion worker, PostgreSQL with `pgvector`, and Redis)
- **Private Media Storage** on **AWS S3** (recommended) or EC2 local disk

---

## Architecture Overview

```mermaid
flowchart LR
  User["Browser (Student / Admin)"] -->|"HTTPS (UI)"| Vercel["Vercel (Next.js Frontend)"]
  User -->|"HTTPS Direct PUT (Video Upload)"| S3["AWS S3 (Private Bucket)"]
  Vercel -->|"/api/* Rewrite (Option A)"| Nginx["EC2 Nginx (HTTPS :443)"]
  User -.->|"Direct API (Option B)"| Nginx
  User -.->|"WSS /ws/classroom"| Nginx
  Nginx -->|":3000"| API["Next.js API + Auth (scripts/start.mjs)"]
  Nginx -->|":3001"| WS["WebSocket Server (ws-server.ts)"]
  API --> PG[("PostgreSQL + pgvector")]
  API --> Redis[("Redis (BullMQ + Pub/Sub)")]
  Worker["Ingestion Worker (worker/index.ts + FFmpeg)"] --> PG
  Worker --> Redis
  Worker --> S3
  API --> S3
```

### Choosing How Vercel Connects to EC2

| Mode | How It Works | Best For |
| --- | --- | --- |
| **Option A: Vercel `/api/*` Rewrite Proxy (Recommended)** | Set `API_BACKEND_URL` on Vercel. Vercel proxies `/api/:path*` to EC2 while keeping `httpOnly` `sameSite: "lax"` cookies first-party in every browser. | Most deployments, especially `*.vercel.app` domains (frame `<img>` tags and material `<a download>` links work with zero third-party cookie issues). |
| **Option B: Direct Cross-Origin (`NEXT_PUBLIC_API_URL`)** | Browser calls `https://api.yourdomain.com` directly, bypassing Vercel proxy bandwidth/timeouts. | Custom apex domain (`app.yourdomain.com` + `api.yourdomain.com` with `COOKIE_DOMAIN=".yourdomain.com"`), or long-running API requests. |

> **Important for Video Uploads:** When `STORAGE_PROVIDER="s3"`, the browser uploads videos directly to an S3 presigned `PUT` URL—never through Vercel or EC2—bypassing Vercel's 4.5 MB request body limit.

---

## Prerequisites

- An **AWS account** (EC2 + S3)
- A **Vercel account**
- A domain or subdomain pointing to your EC2 public IP (e.g., `api.yourdomain.com`) so EC2 can serve **HTTPS** (browsers block HTTPS Vercel pages from calling plain HTTP EC2 endpoints)
- AI provider keys (`OPENAI_API_KEY`, and optionally `ANTHROPIC_API_KEY`, `GOOGLE_AI_API_KEY`)

---

## Part 1: Set Up AWS S3 & EC2 Infrastructure

### 1.1 Create a Private S3 Bucket & IAM Credentials

1. Open **AWS Console → S3 → Create bucket**:
   - Name: e.g., `tritutor-private-media`
   - Region: e.g., `us-east-1`
   - Keep **Block all public access** enabled.
2. Under **Bucket → Permissions → Cross-origin resource sharing (CORS)**, add:
   ```json
   [
     {
       "AllowedHeaders": ["*"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedOrigins": [
         "https://your-app.vercel.app",
         "https://app.yourdomain.com"
       ],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```
   *(Update `AllowedOrigins` after Vercel assigns your production domain.)*
3. Create an **IAM user** (or EC2 Instance Role) with permissions for that bucket:
   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": [
           "s3:PutObject",
           "s3:GetObject",
           "s3:HeadObject",
           "s3:DeleteObject"
         ],
         "Resource": "arn:aws:s3:::tritutor-private-media/*"
       }
     ]
   }
   ```
   Save the `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`.

### 1.2 Launch the EC2 Instance

1. Open **AWS Console → EC2 → Launch instance**:
   - **AMI:** Ubuntu Server 24.04 LTS
   - **Instance type:** `t3.medium` (2 vCPU, 4 GB RAM) or `t3.large` if running heavy FFmpeg jobs concurrently alongside PostgreSQL and Redis
   - **Storage:** 30 GB+ `gp3` EBS volume
   - **Elastic IP:** Allocate and associate an Elastic IP so the IP does not change on reboot.
2. **Security Group Inbound Rules**:
   - `22` (TCP / SSH) — Your IP only
   - `80` (TCP / HTTP) — `0.0.0.0/0` (for Let's Encrypt verification & HTTP→HTTPS redirect)
   - `443` (TCP / HTTPS) — `0.0.0.0/0`
   - Do **not** expose ports `3000`, `3001`, `5432`, or `6379` publicly.
3. **DNS Record:** In your DNS provider (Route 53, Cloudflare, etc.), create an `A` record for `api.yourdomain.com` pointing to your EC2 Elastic IP.

---

## Part 2: Deploy the Backend on AWS EC2

SSH into your EC2 instance:

```bash
ssh -i /path/to/key.pem ubuntu@<EC2_PUBLIC_IP>
```

### 2.1 Install System Packages (Node 20, FFmpeg, Docker, Nginx, Certbot, PM2)

```bash
sudo apt-get update
sudo apt-get install -y curl git ffmpeg nginx certbot python3-certbot-nginx docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker $USER

# Install Node.js 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install PM2 globally
sudo npm install -g pm2
```

Log out and reconnect via SSH so the `docker` group membership takes effect:

```bash
exit
```

### 2.2 Clone Repository & Start PostgreSQL (`pgvector`) + Redis

```bash
git clone <your-git-repo-url> ~/triTutor
cd ~/triTutor

# Start PostgreSQL (with pgvector) and Redis
docker compose up -d postgres redis
```

> **Optional:** If you prefer managed **AWS RDS (PostgreSQL 16 with `pgvector`)** and **AWS ElastiCache (Redis)** instead of Docker containers, skip `docker compose up` and set `DATABASE_URL` and `REDIS_URL` in `.env` to your managed endpoints.

### 2.3 Configure Production `.env` on EC2

```bash
cp .env.example .env
nano .env
```

Generate a strong `AUTH_SECRET` first:

```bash
openssl rand -hex 32
```

Set your EC2 `.env` values:

```env
NODE_ENV="production"

# Database & Redis (update password if changed in docker-compose.yml or using RDS)
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/tritutor?schema=public"
REDIS_URL="redis://localhost:6379"

# Security & URLs
AUTH_SECRET="<paste-generated-64-char-hex-secret>"
AUTH_TOKEN_TTL_SECONDS="86400"
NEXT_PUBLIC_APP_URL="https://your-app.vercel.app"
NEXT_PUBLIC_WS_URL="wss://api.yourdomain.com/ws/classroom"

# Keep API_BACKEND_URL & NEXT_PUBLIC_API_URL empty on EC2
API_BACKEND_URL=""
NEXT_PUBLIC_API_URL=""

# ------------------------------------------------------------------
# CORS & Cookies
# - For Option A (Vercel rewrite proxy): leave CORS_ALLOWED_ORIGINS="" and COOKIE_SAME_SITE="lax"
# - For Option B (Direct cross-origin):
#   * Different apex domains (*.vercel.app -> api.yourdomain.com):
#       CORS_ALLOWED_ORIGINS="https://your-app.vercel.app"
#       COOKIE_SAME_SITE="none"
#       COOKIE_SECURE="true"
#   * Same apex domain (app.yourdomain.com -> api.yourdomain.com):
#       CORS_ALLOWED_ORIGINS="https://app.yourdomain.com"
#       COOKIE_SAME_SITE="lax"
#       COOKIE_SECURE="true"
#       COOKIE_DOMAIN=".yourdomain.com"
# ------------------------------------------------------------------
CORS_ALLOWED_ORIGINS=""
COOKIE_SAME_SITE="lax"
COOKIE_SECURE="true"
COOKIE_DOMAIN=""

# Storage (AWS S3 Private Bucket)
STORAGE_PROVIDER="s3"
AWS_REGION="us-east-1"
AWS_S3_BUCKET="tritutor-private-media"
AWS_ACCESS_KEY_ID="<your-iam-access-key>"
AWS_SECRET_ACCESS_KEY="<your-iam-secret-key>"
AWS_S3_ENDPOINT=""
# Only set STORAGE_PUBLIC_URL="https://api.yourdomain.com" if using STORAGE_PROVIDER="local"
STORAGE_PUBLIC_URL=""
LOCAL_STORAGE_DIR="./storage"
UPLOAD_MAX_BYTES="524288000"

# AI Provider Keys
OPENAI_API_KEY="<your-openai-key>"
ANTHROPIC_API_KEY="<your-anthropic-key>"
GOOGLE_AI_API_KEY="<your-google-ai-key>"
```

### 2.4 Install Dependencies, Push Schema & Build

```bash
npm ci
npm run db:generate
npm run db:push
npm run db:seed   # optional: seeds demo accounts (admin@tritutor.local / student@tritutor.local)
npm run build
```

### 2.5 Start API Server, WebSocket Server & Worker with PM2

`npm start` launches both the Next.js server (`:3000`) and WebSocket server (`:3001`) via `scripts/start.mjs`. `npm run worker:prod` runs the compiled BullMQ ingestion worker (`dist/worker/index.js`).

```bash
pm2 start npm --name "tritutor-api" -- start
pm2 start npm --name "tritutor-worker" -- run worker:prod
pm2 save
pm2 startup
```
*(Run the `sudo env PATH=...` command printed by `pm2 startup` so PM2 auto-starts on EC2 reboot.)*

Verify both processes are running:

```bash
pm2 status
curl http://localhost:3000/api/health
```

### 2.6 Configure Nginx Reverse Proxy + HTTPS (Let's Encrypt)

Create `/etc/nginx/sites-available/tritutor`:

```bash
sudo tee /etc/nginx/sites-available/tritutor > /dev/null <<'EOF'
server {
    listen 80;
    server_name api.yourdomain.com;

    # Allow large uploads if STORAGE_PROVIDER="local" is ever used
    client_max_body_size 512M;

    # Classroom WebSocket server
    location /ws/classroom {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Next.js API & Health endpoints
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
    }
}
EOF
```

Enable the site and issue an SSL certificate:

```bash
sudo ln -sf /etc/nginx/sites-available/tritutor /etc/nginx/sites-enabled/tritutor
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.yourdomain.com
```

Verify HTTPS health check from anywhere:

```bash
curl https://api.yourdomain.com/api/health
```

---

## Part 3: Deploy the Frontend on Vercel

### 3.1 Push Code to Git

Ensure your repository (including `next.config.ts`, `src/middleware.ts`, `src/lib/apiClient.ts`, etc.) is pushed to GitHub, GitLab, or Bitbucket.

### 3.2 Import Project in Vercel

1. Go to **Vercel Dashboard → Add New → Project** and select your repository.
2. Set **Build & Development Settings**:
   - **Framework Preset:** `Next.js`
   - **Install Command:** `npm ci`
   - **Build Command:** `npm run build:web`
   - **Output Directory:** `.next` (default)

### 3.3 Configure Vercel Environment Variables

Go to **Project → Settings → Environment Variables** and add variables for **Production** (and Preview if desired):

#### Option A: Vercel Rewrite Proxy (Recommended)

| Variable | Value |
| --- | --- |
| `API_BACKEND_URL` | `https://api.yourdomain.com` |
| `NEXT_PUBLIC_APP_URL` | `https://your-app.vercel.app` (or custom frontend domain) |
| `NEXT_PUBLIC_WS_URL` | `wss://api.yourdomain.com/ws/classroom` |

#### Option B: Direct Cross-Origin Calls

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://api.yourdomain.com` |
| `NEXT_PUBLIC_APP_URL` | `https://your-app.vercel.app` (or `https://app.yourdomain.com`) |
| `NEXT_PUBLIC_WS_URL` | `wss://api.yourdomain.com/ws/classroom` |

> **Security Note:** Do **not** add `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `AWS_SECRET_ACCESS_KEY`, or AI API keys to Vercel. Those stay exclusively on EC2.

### 3.4 Deploy & Finalize URLs

1. Click **Deploy** in Vercel.
2. Once Vercel gives you the final URL (e.g., `https://tritutor.vercel.app`, or your custom domain `https://app.yourdomain.com`):
   - Update your **S3 Bucket CORS** `AllowedOrigins` to match the exact Vercel URL.
   - Update `NEXT_PUBLIC_APP_URL` (and `CORS_ALLOWED_ORIGINS` if using Option B) in EC2 `.env`, then restart the API process:
     ```bash
     pm2 restart tritutor-api
     ```
   - Update `NEXT_PUBLIC_APP_URL` in Vercel Environment Variables if it changed, and trigger a **Redeploy** (required because `NEXT_PUBLIC_*` variables are inlined at build time).

---

## Part 4: Updating Deployments & Troubleshooting

### Updating After Code Changes

- **Vercel:** Push to your Git branch — Vercel auto-builds and deploys.
- **EC2:**
  ```bash
  cd ~/triTutor
  git pull
  npm ci
  npm run db:generate
  npm run db:push   # if prisma/schema.prisma changed
  npm run build
  pm2 restart tritutor-api tritutor-worker
  ```

### Common Issues

| Symptom | Cause & Fix |
| --- | --- |
| **Video upload fails on `PUT` step** | Missing or mismatched **S3 Bucket CORS** `AllowedOrigins` for your Vercel URL. Check DevTools Network tab for CORS errors. |
| **`401 Unauthorized` after login (Option B)** | Cross-site cookie blocked by browser. Use **Option A (`API_BACKEND_URL` rewrite)**, or share an apex domain with `COOKIE_DOMAIN=".yourdomain.com"`, or set `COOKIE_SAME_SITE="none"` and `COOKIE_SECURE="true"`. |
| **Frame images or material downloads fail with `401` in Option B** | `<img>` and `<a download>` do not send `Authorization: Bearer` headers. Use **Option A** or same-apex `COOKIE_DOMAIN`. |
| **Mixed Content blocked error in browser** | Vercel is `https://` while EC2 URL is `http://`. Ensure EC2 Nginx has Certbot TLS and all URLs use `https://` / `wss://`. |
| **Video stays queued / Redis error** | Check `pm2 logs tritutor-worker` and `docker compose ps` on EC2 to verify Redis and `tritutor-worker` are running. |
| **Upload fails at 4.5 MB** | `STORAGE_PROVIDER="local"` routed through Vercel rewrites hits Vercel's 4.5 MB body cap. Use `STORAGE_PROVIDER="s3"` (recommended) or set `STORAGE_PUBLIC_URL="https://api.yourdomain.com"` with `CORS_ALLOWED_ORIGINS` so uploads go directly to EC2. |
