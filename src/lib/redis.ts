import IORedis from "ioredis";
import { Queue } from "bullmq";
import { ServiceUnavailableError } from "../server/errors";
import { env } from "./env";

const globalForRedis = globalThis as unknown as {
  tritutorRedis?: IORedis;
  tritutorIngestionQueue?: Queue;
};

export function formatRedisError(err: unknown): string {
  if (err && typeof err === "object") {
    const agg = err as { message?: string; code?: string; errors?: unknown[] };
    if (Array.isArray(agg.errors) && agg.errors.length > 0) {
      const inner = agg.errors
        .map((e) => (e instanceof Error ? e.message || (e as { code?: string }).code || String(e) : String(e)))
        .filter(Boolean)
        .join("; ");
      if (inner) return inner;
    }
    if (typeof agg.message === "string" && agg.message.trim()) return agg.message;
    if (typeof agg.code === "string" && agg.code.trim()) return agg.code;
  }
  return String(err ?? "Unknown Redis error");
}

export function getRedisConnectionOptions() {
  const url = new URL(env.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    tls: url.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null as null
  };
}

export function getRedis(): IORedis {
  if (!globalForRedis.tritutorRedis) {
    const client = new IORedis(env.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => (times <= 3 ? times * 500 : null)
    });
    client.on("error", () => undefined);
    globalForRedis.tritutorRedis = client;
  }
  return globalForRedis.tritutorRedis;
}

export async function assertIngestionRedisReachable(timeoutMs = 3000): Promise<void> {
  const client = new IORedis(env.redisUrl, {
    connectTimeout: timeoutMs,
    commandTimeout: timeoutMs,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: () => null
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    await client.ping();
  } catch (err) {
    const detail = formatRedisError(err);
    throw new ServiceUnavailableError(
      `Redis ingestion queue is unreachable (${detail}). Ensure Redis is running before queueing video processing.`
    );
  } finally {
    client.disconnect();
  }
}

export function getIngestionQueue(): Queue {
  if (!globalForRedis.tritutorIngestionQueue) {
    globalForRedis.tritutorIngestionQueue = new Queue(env.media.queueName, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 50,
        removeOnFail: 100
      }
    });
  }
  return globalForRedis.tritutorIngestionQueue;
}
