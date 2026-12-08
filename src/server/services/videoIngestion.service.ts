import path from "path";
import { v4 as uuidv4 } from "uuid";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { assertIngestionRedisReachable, getIngestionQueue } from "@/lib/redis";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal, assertRoles } from "@/server/auth";
import { BadRequestError, NotFoundError, ServiceUnavailableError } from "@/server/errors";
import { getPrivateStorage } from "@/server/storage";

const ALLOWED_EXTENSIONS = new Set([".mp4", ".mov", ".webm", ".mkv"]);

export const videoIngestionService = {
  async initUpload(
    principal: AuthPrincipal,
    input: {
      title: string;
      description?: string;
      subject: string;
      softwareDomain?: string;
      language?: string;
      difficulty?: string;
      tags?: string[];
      topicId?: string;
      originalFilename: string;
      mimeType: string;
      sizeBytes: number;
    }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);

    const ext = path.extname(input.originalFilename).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new BadRequestError("Unsupported video format. Allowed: MP4, MOV, WebM, MKV.");
    }
    if (input.sizeBytes <= 0 || input.sizeBytes > env.storage.maxUploadBytes) {
      throw new BadRequestError(`Video size must be between 1 byte and ${env.storage.maxUploadBytes} bytes.`);
    }

    const storage = getPrivateStorage();
    const videoId = uuidv4();
    const cleanName = path.basename(input.originalFilename).replace(/[^a-zA-Z0-9._-]/g, "_");
    const storageKey = `source-videos/${principal.organizationId}/${videoId}/${cleanName}`;

    const signed = await storage.createPresignedUpload({
      key: storageKey,
      contentType: input.mimeType || "video/mp4"
    });

    const video = await prisma.sourceVideo.create({
      data: {
        id: videoId,
        organizationId: principal.organizationId,
        uploadedById: principal.userId,
        topicId: input.topicId ?? null,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        subject: input.subject.trim(),
        softwareDomain: input.softwareDomain?.trim() || null,
        language: input.language || "en",
        difficulty: input.difficulty || "beginner",
        tags: input.tags ?? [],
        originalFilename: input.originalFilename,
        mimeType: input.mimeType || "video/mp4",
        sizeBytes: BigInt(input.sizeBytes),
        storageBucket: storage.bucket,
        storageKey,
        status: "pending_upload"
      }
    });

    await prisma.auditLog.create({
      data: {
        organizationId: principal.organizationId,
        actorUserId: principal.userId,
        action: "source_video.upload_initialized",
        resourceType: "source_video",
        resourceId: video.id
      }
    });

    return {
      video: { ...video, sizeBytes: Number(video.sizeBytes) },
      upload: signed
    };
  },

  async enqueueProcessing(principal: AuthPrincipal, videoId: string, idempotencyKey?: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);

    const video = await prisma.sourceVideo.findFirst({
      where: { id: videoId, organizationId: principal.organizationId, deletedAt: null }
    });
    if (!video) throw new NotFoundError("Source video not found.");

    const storage = getPrivateStorage();
    const head = await storage.headObject(video.storageKey);
    if (!head.exists) {
      throw new BadRequestError("Uploaded file was not found in private storage.");
    }

    const key = idempotencyKey?.trim() || `proc-${video.id}-${Date.now()}`;
    const existing = await prisma.videoProcessingJob.findUnique({
      where: { sourceVideoId_idempotencyKey: { sourceVideoId: video.id, idempotencyKey: key } }
    });
    if (existing) return existing;

    // Fail fast before creating a queued DB job if required AI keys or Redis are unavailable.
    aiAdapters.assertIngestionConfigured();
    await assertIngestionRedisReachable();

    await prisma.sourceVideo.update({
      where: { id: video.id },
      data: { status: "processing", sizeBytes: BigInt(head.sizeBytes ?? Number(video.sizeBytes)) }
    });

    const job = await prisma.videoProcessingJob.create({
      data: {
        organizationId: principal.organizationId,
        sourceVideoId: video.id,
        triggeredById: principal.userId,
        idempotencyKey: key,
        status: "queued",
        currentStep: "queued",
        progressPercent: 5
      }
    });

    const queue = getIngestionQueue();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const bull = await Promise.race([
        queue.add("process-source-video", { jobId: job.id }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Timed out waiting for Redis ingestion queue.")),
            5000
          );
        })
      ]);

      return await prisma.videoProcessingJob.update({
        where: { id: job.id },
        data: { queueJobId: bull.id ? String(bull.id) : null }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await prisma.videoProcessingJob.update({
        where: { id: job.id },
        data: { status: "failed", currentStep: "failed", lastError: msg, failedAt: new Date() }
      });
      await prisma.sourceVideo.update({
        where: { id: video.id },
        data: { status: "failed" }
      });
      throw new ServiceUnavailableError(`Failed to enqueue video processing job: ${msg}`);
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  async listVideos(principal: AuthPrincipal) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const rows = await prisma.sourceVideo.findMany({
      where: { organizationId: principal.organizationId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      include: {
        jobs: { orderBy: { createdAt: "desc" }, take: 1 },
        _count: { select: { knowledge: true, frames: true, segments: true } }
      }
    });
    return rows.map((r) => ({ ...r, sizeBytes: Number(r.sizeBytes) }));
  },

  async getVideoDetail(principal: AuthPrincipal, videoId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const video = await prisma.sourceVideo.findFirst({
      where: { id: videoId, organizationId: principal.organizationId, deletedAt: null },
      include: {
        jobs: { orderBy: { createdAt: "desc" } },
        segments: { orderBy: { segmentIndex: "asc" } },
        frames: { orderBy: { timestampMs: "asc" } },
        knowledge: { orderBy: { sourceStartMs: "asc" } }
      }
    });
    if (!video) throw new NotFoundError("Source video not found.");

    const storage = getPrivateStorage();
    const sourceSigned = await storage.createPresignedDownload({ key: video.storageKey, expiresInSec: 300 });
    const framesWithUrls = await Promise.all(
      video.frames.map(async (f) => ({
        ...f,
        signedUrl: (await storage.createPresignedDownload({ key: f.storageKey, expiresInSec: 600 })).url
      }))
    );

    return {
      ...video,
      sizeBytes: Number(video.sizeBytes),
      privatePlaybackUrl: sourceSigned.url,
      frames: framesWithUrls
    };
  },

  async listProcessingJobs(principal: AuthPrincipal) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    return prisma.videoProcessingJob.findMany({
      where: { organizationId: principal.organizationId },
      orderBy: { createdAt: "desc" },
      include: { sourceVideo: { select: { id: true, title: true, originalFilename: true } } }
    });
  },

  async deleteVideo(principal: AuthPrincipal, videoId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const video = await prisma.sourceVideo.findFirst({
      where: { id: videoId, organizationId: principal.organizationId, deletedAt: null }
    });
    if (!video) throw new NotFoundError("Source video not found.");
    await prisma.sourceVideo.update({ where: { id: video.id }, data: { deletedAt: new Date(), status: "deleted" } });
    return { deleted: true, id: video.id };
  }
};
