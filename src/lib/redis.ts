import IORedis from "ioredis";
import { Queue } from "bullmq";
import { ServiceUnavailableError } from "../server/errors";
import { env } from "./env";

const globalForRedis = globalThis as unknown as {
  framewiseRedis?: IORedis;
  framewiseIngestionQueue?: Queue;
};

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
  if (!globalForRedis.framewiseRedis) {
    const client = new IORedis(env.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: (times) => (times <= 3 ? times * 500 : null)
    });
    client.on("error", () => undefined);
    globalForRedis.framewiseRedis = client;
  }
  return globalForRedis.framewiseRedis;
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
    const detail = err instanceof Error ? err.message : String(err);
    throw new ServiceUnavailableError(
      `Redis ingestion queue is unreachable (${detail}). Ensure Redis is running before queueing video processing.`
    );
  } finally {
    client.disconnect();
  }
}

export function getIngestionQueue(): Queue {
  if (!globalForRedis.framewiseIngestionQueue) {
    globalForRedis.framewiseIngestionQueue = new Queue(env.media.queueName, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: 50,
        removeOnFail: 100
      }
    });
  }
  return globalForRedis.framewiseIngestionQueue;
}
