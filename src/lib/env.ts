import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://postgres:postgres@localhost:5432/tritutor?schema=public",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  authSecret:
    process.env.AUTH_SECRET ||
    "tritutor-dev-only-secret-change-in-production-32chars-minimum",
  authTokenTtlSeconds: Number(process.env.AUTH_TOKEN_TTL_SECONDS || 86400),
  appUrl: process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  apiUrl: (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/+$/, ""),
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:3001/ws/classroom",
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  cookie: {
    sameSite: (process.env.COOKIE_SAME_SITE === "none" || process.env.COOKIE_SAME_SITE === "strict"
      ? process.env.COOKIE_SAME_SITE
      : "lax") as "lax" | "strict" | "none",
    secure: process.env.COOKIE_SECURE
      ? process.env.COOKIE_SECURE === "true"
      : process.env.NODE_ENV === "production" || process.env.COOKIE_SAME_SITE === "none",
    domain: process.env.COOKIE_DOMAIN?.trim() || undefined
  },
  storage: {
    provider: (process.env.STORAGE_PROVIDER || "local") as "s3" | "local",
    region: process.env.AWS_REGION || "us-east-1",
    bucket: process.env.AWS_S3_BUCKET || "tritutor-private-media",
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
    endpoint: process.env.AWS_S3_ENDPOINT || undefined,
    publicUrl: (process.env.STORAGE_PUBLIC_URL || "").replace(/\/+$/, ""),
    localDir: path.resolve(process.cwd(), process.env.LOCAL_STORAGE_DIR || "./storage"),
    maxUploadBytes: Number(process.env.UPLOAD_MAX_BYTES || 524288000)
  },
  ai: {
    openaiApiKey: process.env.OPENAI_API_KEY || "",
    anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
    googleApiKey: process.env.GOOGLE_AI_API_KEY || "",
    openaiTranscriptionModel: process.env.OPENAI_TRANSCRIPTION_MODEL || "whisper-1",
    openaiEmbeddingModel: process.env.OPENAI_EMBEDDING_MODEL || "text-embedding-3-small",
    openaiClassifierModel: process.env.OPENAI_CLASSIFIER_MODEL || "gpt-4o-mini",
    openaiTtsModel: process.env.OPENAI_TTS_MODEL || "tts-1",
    openaiRealtimeModel:
      process.env.OPENAI_REALTIME_MODEL || "gpt-realtime",
    anthropicExtractionModel:
      process.env.ANTHROPIC_EXTRACTION_MODEL || "claude-sonnet-5-5",
    anthropicTutorModel: process.env.ANTHROPIC_TUTOR_MODEL || "claude-sonnet-5-5",
    googleVisionModel: process.env.GOOGLE_VISION_MODEL || "gemini-2.0-flash"
  },
  voice: {
    provider: process.env.VOICE_PROVIDER || "openai_realtime",
    apiKey: process.env.VOICE_API_KEY || process.env.OPENAI_API_KEY || "",
    defaultLanguage: process.env.VOICE_DEFAULT_LANGUAGE || "en"
  },
  media: {
    ffmpegPath: process.env.FFMPEG_PATH || "ffmpeg",
    ffprobePath: process.env.FFPROBE_PATH || "ffprobe",
    queueName: process.env.INGESTION_QUEUE_NAME || "tritutor-video-ingestion",
    workerConcurrency: Number(process.env.INGESTION_WORKER_CONCURRENCY || 2),
    sceneThreshold: Number(process.env.SCENE_CHANGE_THRESHOLD || 0.28),
    maxFrames: Number(process.env.MAX_EXTRACTED_FRAMES || 36),
    fallbackIntervalSec: Number(process.env.FALLBACK_FRAME_INTERVAL_SEC || 15)
  }
} as const;
