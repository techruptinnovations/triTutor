import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import { Prisma } from "@prisma/client";
import { UnrecoverableError, Worker } from "bullmq";
import { prisma } from "../src/lib/db";
import { env } from "../src/lib/env";
import { logger } from "../src/lib/logger";
import { formatRedisError, getRedisConnectionOptions } from "../src/lib/redis";
import { aiAdapters } from "../src/server/aiAdapters";
import { ConfigurationError } from "../src/server/errors";
import { knowledgeService } from "../src/server/services/knowledge.service";
import { getPrivateStorage } from "../src/server/storage";

const execFileAsync = promisify(execFile);

interface ProbeSummary {
  durationSeconds: number;
  width: number | null;
  height: number | null;
  fps: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
}

async function probeMedia(videoPath: string): Promise<ProbeSummary> {
  let stdout: string;
  try {
    const result = await execFileAsync(env.media.ffprobePath, [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      videoPath
    ]);
    stdout = result.stdout;
  } catch (err) {
    const fileSize = fs.existsSync(videoPath) ? fs.statSync(videoPath).size : 0;
    const execErr = err as { stderr?: string; message?: string };
    const detail = execErr.stderr?.trim() || execErr.message || String(err);
    throw new Error(`ffprobe failed (${fileSize} bytes): ${detail}`);
  }
  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
    }>;
  };
  const v = data.streams?.find((s) => s.codec_type === "video");
  const a = data.streams?.find((s) => s.codec_type === "audio");
  let fps: number | null = null;
  if (v?.avg_frame_rate && v.avg_frame_rate.includes("/")) {
    const [num, den] = v.avg_frame_rate.split("/").map(Number);
    if (den > 0) fps = Number((num / den).toFixed(2));
  }
  return {
    durationSeconds: Number(data.format?.duration ?? 0),
    width: v?.width ?? null,
    height: v?.height ?? null,
    fps,
    videoCodec: v?.codec_name ?? null,
    audioCodec: a?.codec_name ?? null
  };
}

async function extractAudio(videoPath: string, outAudioPath: string): Promise<boolean> {
  try {
    await execFileAsync(env.media.ffmpegPath, [
      "-y",
      "-i",
      videoPath,
      "-vn",
      "-acodec",
      "libmp3lame",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-b:a",
      "64k",
      outAudioPath
    ]);
    return fs.existsSync(outAudioPath) && fs.statSync(outAudioPath).size > 200;
  } catch {
    return false;
  }
}

function filterBlankFrames(
  items: Array<{ path: string; timestampMs: number; reason: "scene_change" | "interval_fallback" }>
) {
  if (items.length <= 2) return items;
  const sizes = items.map((i) => fs.statSync(i.path).size).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)] || 0;
  const minBytes = Math.max(5000, Math.round(median * 0.28));
  const kept = items.filter((i) => fs.statSync(i.path).size >= minBytes);
  return kept.length > 0 ? kept : items;
}

async function extractSceneAndFallbackFrames(
  videoPath: string,
  outDir: string,
  durationSeconds: number
): Promise<Array<{ path: string; timestampMs: number; reason: "scene_change" | "interval_fallback" }>> {
  fs.mkdirSync(outDir, { recursive: true });
  const threshold = env.media.sceneThreshold;
  const maxFrames = env.media.maxFrames;

  const sceneItems: Array<{
    path: string;
    timestampMs: number;
    reason: "scene_change" | "interval_fallback";
  }> = [];
  try {
    const { stderr } = await execFileAsync(env.media.ffmpegPath, [
      "-y",
      "-i",
      videoPath,
      "-vf",
      `select='gt(scene,${threshold})',showinfo`,
      "-vsync",
      "vfr",
      "-frames:v",
      String(maxFrames * 3),
      path.join(outDir, "scene_%04d.jpg")
    ]);

    const files = fs
      .readdirSync(outDir)
      .filter((f) => f.startsWith("scene_") && f.endsWith(".jpg"))
      .sort();

    if (files.length >= 1) {
      const timestamps: number[] = [];
      const regex = /pts_time:([0-9.]+)/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(stderr)) !== null) {
        timestamps.push(Math.round(Number(match[1]) * 1000));
      }
      const raw = files.map((file, idx) => ({
        path: path.join(outDir, file),
        timestampMs:
          timestamps[idx] ?? Math.round(((idx + 1) / (files.length + 1)) * durationSeconds * 1000),
        reason: "scene_change" as const
      }));

      // Keep the settled (latest) frame in rapid <2.5s transition bursts
      const nonBlank = filterBlankFrames(raw);
      for (const item of nonBlank) {
        const prev = sceneItems[sceneItems.length - 1];
        if (prev && item.timestampMs - prev.timestampMs < 2500) {
          sceneItems[sceneItems.length - 1] = item;
        } else {
          sceneItems.push(item);
        }
      }
    }
  } catch {
    // Fallback to uniform adaptive sampling
  }

  // Always sample uniform intervals so long software UI demos with subtle pixel changes are captured
  const interval = Math.max(12, Math.ceil(durationSeconds / Math.min(maxFrames, 20)));
  try {
    await execFileAsync(env.media.ffmpegPath, [
      "-y",
      "-i",
      videoPath,
      "-vf",
      `fps=1/${interval}`,
      "-frames:v",
      String(maxFrames),
      path.join(outDir, "interval_%04d.jpg")
    ]);
  } catch {
    // Ignore if interval sampling fails on very short clips
  }

  const intervalRaw = fs
    .readdirSync(outDir)
    .filter((f) => f.startsWith("interval_") && f.endsWith(".jpg"))
    .sort()
    .map((file, idx) => ({
      path: path.join(outDir, file),
      timestampMs: idx * interval * 1000,
      reason: "interval_fallback" as const
    }));
  const intervalClean = filterBlankFrames(intervalRaw);

  const merged: Array<{ path: string; timestampMs: number; reason: "scene_change" | "interval_fallback" }> = [
    ...sceneItems
  ];
  for (const iv of intervalClean) {
    const tooClose = merged.some((m) => Math.abs(m.timestampMs - iv.timestampMs) < 18000);
    if (!tooClose) {
      merged.push(iv);
    }
  }

  merged.sort((a, b) => a.timestampMs - b.timestampMs);
  if (merged.length <= maxFrames) return merged;

  // Evenly thin out if merged exceeds maxFrames
  const step = merged.length / maxFrames;
  const thinned: typeof merged = [];
  for (let i = 0; i < maxFrames; i++) {
    thinned.push(merged[Math.min(merged.length - 1, Math.floor(i * step))]);
  }
  return thinned;
}

export async function processVideoJob(jobId: string) {
  const job = await prisma.videoProcessingJob.findUnique({
    where: { id: jobId },
    include: { sourceVideo: true }
  });
  if (!job) throw new UnrecoverableError(`Job not found: ${jobId}`);

  const storage = getPrivateStorage();
  const tmpDir = path.join(os.tmpdir(), `tritutor-ingest-${job.id}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  const ext = path.extname(job.sourceVideo.originalFilename) || ".mp4";
  const localVideoPath = path.join(tmpDir, `source${ext}`);
  const localAudioPath = path.join(tmpDir, "audio.mp3");

  const setProgress = async (
    status:
      | "inspecting"
      | "extracting_audio"
      | "transcribing"
      | "detecting_scenes"
      | "extracting_frames"
      | "analyzing_frames"
      | "extracting_knowledge"
      | "completed",
    progressPercent: number
  ) => {
    await prisma.videoProcessingJob.update({
      where: { id: job.id },
      data: { status, currentStep: status, progressPercent }
    });
  };

  try {
    await prisma.videoProcessingJob.update({
      where: { id: job.id },
      data: { attempts: { increment: 1 }, startedAt: job.startedAt ?? new Date(), lastError: null }
    });

    // Validate required AI keys upfront before downloading or running ffmpeg.
    aiAdapters.assertIngestionConfigured();

    await storage.downloadToFile(job.sourceVideo.storageKey, localVideoPath);

    // STEP 1 — FFprobe inspection
    await setProgress("inspecting", 12);
    const probe = await probeMedia(localVideoPath);
    await prisma.sourceVideo.update({
      where: { id: job.sourceVideoId },
      data: {
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec
      }
    });

    // STEP 2 — Audio extraction
    await setProgress("extracting_audio", 24);
    const hasAudio = await extractAudio(localVideoPath, localAudioPath);

    // STEP 3 — Speech Transcription
    await setProgress("transcribing", 38);
    let segments: Array<{ index: number; startMs: number; endMs: number; text: string }> = [];
    if (hasAudio && env.ai.openaiApiKey) {
      const tr = await aiAdapters.transcribeAudioFile(localAudioPath, job.sourceVideo.language);
      const transcriptRow = await prisma.transcript.create({
        data: {
          sourceVideoId: job.sourceVideoId,
          language: tr.language,
          fullText: tr.fullText,
          provider: tr.provider,
          model: tr.model
        }
      });
      await prisma.transcriptSegment.deleteMany({ where: { sourceVideoId: job.sourceVideoId } });
      for (const s of tr.segments) {
        await prisma.transcriptSegment.create({
          data: {
            sourceVideoId: job.sourceVideoId,
            transcriptId: transcriptRow.id,
            segmentIndex: s.segmentIndex,
            startMs: s.startMs,
            endMs: s.endMs,
            text: s.text,
            language: tr.language,
            confidence: s.confidence
          }
        });
      }
      segments = tr.segments.map((s) => ({
        index: s.segmentIndex,
        startMs: s.startMs,
        endMs: s.endMs,
        text: s.text
      }));
    } else if (hasAudio && !env.ai.openaiApiKey) {
      logger.warn("worker.transcription_skipped", {
        jobId: job.id,
        reason: "OPENAI_API_KEY not configured"
      });
    }

    // STEP 4 — Scene Detection & Frame Extraction
    await setProgress("detecting_scenes", 52);
    const extracted = await extractSceneAndFallbackFrames(
      localVideoPath,
      path.join(tmpDir, "frames"),
      Math.max(probe.durationSeconds, 1)
    );

    await setProgress("extracting_frames", 65);
    await prisma.extractedFrame.deleteMany({ where: { sourceVideoId: job.sourceVideoId } });
    await prisma.videoScene.deleteMany({ where: { sourceVideoId: job.sourceVideoId } });

    const frameInputsForVision: Array<{
      frameIndex: number;
      timestampMs: number;
      imageBase64: string;
      dbId: string;
    }> = [];

    for (let i = 0; i < extracted.length; i++) {
      const item = extracted[i];
      const nextTs =
        extracted[i + 1]?.timestampMs ?? Math.round(probe.durationSeconds * 1000);
      const scene = await prisma.videoScene.create({
        data: {
          sourceVideoId: job.sourceVideoId,
          sceneIndex: i,
          startMs: item.timestampMs,
          endMs: Math.max(item.timestampMs + 1000, nextTs)
        }
      });

      const buf = fs.readFileSync(item.path);
      const frameKey = `extracted-frames/${job.organizationId}/${job.sourceVideoId}/frame_${i}.jpg`;
      await storage.putBuffer({ key: frameKey, body: buf, contentType: "image/jpeg" });

      const frameRow = await prisma.extractedFrame.create({
        data: {
          organizationId: job.organizationId,
          sourceVideoId: job.sourceVideoId,
          sceneId: scene.id,
          frameIndex: i,
          timestampMs: item.timestampMs,
          selectionReason: item.reason,
          storageBucket: storage.bucket,
          storageKey: frameKey,
          width: probe.width,
          height: probe.height
        }
      });

      frameInputsForVision.push({
        frameIndex: i,
        timestampMs: item.timestampMs,
        imageBase64: buf.toString("base64"),
        dbId: frameRow.id
      });
    }

    // STEP 5 — Vision AI Frame Analysis
    await setProgress("analyzing_frames", 78);
    const vision = await aiAdapters.analyzeFramesBatch(
      frameInputsForVision.map(({ frameIndex, timestampMs, imageBase64 }) => ({
        frameIndex,
        timestampMs,
        imageBase64
      }))
    );

    const visionByIdx = new Map(vision.results.map((r) => [r.frameIndex, r]));
    for (const f of frameInputsForVision) {
      const v = visionByIdx.get(f.frameIndex);
      if (v) {
        await prisma.extractedFrame.update({
          where: { id: f.dbId },
          data: {
            ocrText: v.ocrText || "",
            visionSummary: v.visionSummary || "",
            detectedSoftware: v.detectedSoftware,
            uiElements: (v.uiElements ?? []) as Prisma.InputJsonValue,
            parameters: (v.parameters ?? []) as Prisma.InputJsonValue
          }
        });
      }
    }

    // STEP 6 — Multimodal Structured Knowledge Extraction
    await setProgress("extracting_knowledge", 88);
    if (segments.length > 0 || frameInputsForVision.length > 0) {
      const extractedKnowledge = await aiAdapters.extractMultimodalKnowledge({
        videoTitle: job.sourceVideo.title,
        subject: job.sourceVideo.subject,
        softwareDomain: job.sourceVideo.softwareDomain,
        segments,
        frames: frameInputsForVision.map((f) => {
          const v = visionByIdx.get(f.frameIndex);
          return {
            frameIndex: f.frameIndex,
            timestampMs: f.timestampMs,
            ocrText: v?.ocrText ?? "",
            visionSummary: v?.visionSummary ?? ""
          };
        })
      });

      for (const candidate of extractedKnowledge.records) {
        const rec = await prisma.knowledgeRecord.create({
          data: {
            organizationId: job.organizationId,
            topicId: job.sourceVideo.topicId,
            sourceVideoId: job.sourceVideoId,
            knowledgeType: candidate.knowledgeType || "concept",
            title: candidate.title,
            subtopicLabel: candidate.subtopicLabel ?? null,
            explanation: candidate.explanation || candidate.content,
            content: candidate.content,
            softwareName: candidate.softwareName ?? null,
            softwareVersion: candidate.softwareVersion ?? null,
            toolName: candidate.toolName ?? null,
            menuPath: candidate.menuPath ?? null,
            keyboardShortcut: candidate.keyboardShortcut ?? null,
            parameterNames: candidate.parameterNames ?? [],
            parameterValues: (candidate.parameterValues ?? []) as Prisma.InputJsonValue,
            relatedConcepts: candidate.relatedConcepts ?? [],
            expectedOutcome: candidate.expectedOutcome ?? null,
            prerequisites: (candidate.prerequisites ?? []) as Prisma.InputJsonValue,
            warnings: (candidate.warnings ?? []) as Prisma.InputJsonValue,
            examples: (candidate.examples ?? []) as Prisma.InputJsonValue,
            tags: candidate.tags ?? [],
            sourceStartMs: candidate.sourceStartMs ?? 0,
            sourceEndMs: candidate.sourceEndMs ?? 0,
            uncertainFields: candidate.uncertainFields ?? [],
            conflictFlag: Boolean(candidate.conflictFlag),
            conflictNote: candidate.conflictNote ?? null,
            extractionModel: extractedKnowledge.modelUsed,
            extractionConfidence: candidate.extractionConfidence ?? 0.85,
            reviewStatus: "pending"
          }
        });

        for (const s of candidate.steps ?? []) {
          await prisma.knowledgeStep.create({
            data: {
              knowledgeRecordId: rec.id,
              stepNumber: s.stepNumber,
              instruction: s.instruction,
              toolName: s.toolName ?? null,
              menuPath: s.menuPath ?? null,
              shortcut: s.shortcut ?? null,
              parameterSummary: s.parameterSummary ?? null,
              startMs: s.startMs ?? 0,
              endMs: s.endMs ?? 0
            }
          });
        }

        for (const ev of candidate.evidence ?? []) {
          const matchedFrame =
            ev.frameIndex !== undefined
              ? frameInputsForVision.find((f) => f.frameIndex === ev.frameIndex)
              : undefined;
          await prisma.knowledgeEvidence.create({
            data: {
              knowledgeRecordId: rec.id,
              sourceVideoId: job.sourceVideoId,
              evidenceType: ev.evidenceType || "combined",
              startMs: ev.startMs ?? 0,
              endMs: ev.endMs ?? 0,
              extractedFrameId: matchedFrame?.dbId ?? null,
              quoteText: ev.quoteText ?? null,
              confidence: ev.confidence ?? 0.85
            }
          });
        }

        await knowledgeService.upsertEmbeddingForRecord(rec.id, "pending").catch(() => undefined);
      }
    }

    await prisma.sourceVideo.update({
      where: { id: job.sourceVideoId },
      data: { status: "ready" }
    });
    await prisma.videoProcessingJob.update({
      where: { id: job.id },
      data: {
        status: "completed",
        currentStep: "completed",
        progressPercent: 100,
        completedAt: new Date()
      }
    });

    logger.info("worker.video_processed", {
      jobId: job.id,
      videoId: job.sourceVideoId,
      frames: frameInputsForVision.length,
      segments: segments.length
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await prisma.videoProcessingJob.update({
      where: { id: job.id },
      data: { status: "failed", currentStep: "failed", lastError: msg, failedAt: new Date() }
    });
    await prisma.sourceVideo.update({
      where: { id: job.sourceVideoId },
      data: { status: "failed" }
    });
    logger.error("worker.video_failed", {
      jobId: job.id,
      error: msg,
      unrecoverable: err instanceof ConfigurationError
    });
    if (err instanceof ConfigurationError) {
      throw new UnrecoverableError(msg);
    }
    throw err;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  const worker = new Worker<{ jobId: string }>(
    env.media.queueName,
    async (bullJob) => processVideoJob(bullJob.data.jobId),
    {
      connection: getRedisConnectionOptions(),
      concurrency: env.media.workerConcurrency
    }
  );
  logger.info("worker.started", { queue: env.media.queueName });
  worker.on("error", (err) => {
    logger.error("worker.error", {
      queue: env.media.queueName,
      error: formatRedisError(err)
    });
  });

  const shutdown = async () => {
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
