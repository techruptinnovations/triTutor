import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal, assertRoles } from "@/server/auth";
import { BadRequestError, NotFoundError } from "@/server/errors";
import { getPrivateStorage } from "@/server/storage";
import { frameAccessService } from "./frameAccess.service";

export const knowledgeService = {
  async listKnowledge(
    principal: AuthPrincipal,
    filters?: { topicId?: string; sourceVideoId?: string; reviewStatus?: string; search?: string }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const records = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        ...(filters?.topicId ? { topicId: filters.topicId } : {}),
        ...(filters?.sourceVideoId ? { sourceVideoId: filters.sourceVideoId } : {}),
        ...(filters?.reviewStatus ? { reviewStatus: filters.reviewStatus as any } : {}),
        ...(filters?.search
          ? {
              OR: [
                { title: { contains: filters.search, mode: "insensitive" } },
                { explanation: { contains: filters.search, mode: "insensitive" } },
                { content: { contains: filters.search, mode: "insensitive" } }
              ]
            }
          : {})
      },
      orderBy: [{ sourceStartMs: "asc" }, { createdAt: "desc" }],
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        evidence: true,
        sourceVideo: { select: { id: true, title: true } }
      }
    });
    return records;
  },

  async getKnowledgeDetail(principal: AuthPrincipal, recordId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const record = await prisma.knowledgeRecord.findFirst({
      where: { id: recordId, organizationId: principal.organizationId },
      include: {
        steps: { orderBy: { stepNumber: "asc" } },
        evidence: true,
        versions: { orderBy: { version: "desc" } },
        reviews: { orderBy: { createdAt: "desc" } },
        sourceVideo: { select: { id: true, title: true } }
      }
    });
    if (!record) throw new NotFoundError("Knowledge record not found.");

    const frameIds = record.evidence
      .map((e) => e.extractedFrameId)
      .filter((id): id is string => Boolean(id));
    const frames = frameIds.length
      ? await prisma.extractedFrame.findMany({ where: { id: { in: frameIds } } })
      : [];
    const storage = getPrivateStorage();
    const frameDetails = await Promise.all(
      frames.map(async (f) => ({
        ...f,
        signedUrl: (await storage.createPresignedDownload({ key: f.storageKey, expiresInSec: 600 })).url
      }))
    );

    return { record, frames: frameDetails };
  },

  async updateKnowledge(
    principal: AuthPrincipal,
    recordId: string,
    patch: {
      title?: string;
      subtopicLabel?: string | null;
      topicId?: string | null;
      explanation?: string;
      content?: string;
      parameterNames?: string[];
      parameterValues?: unknown;
      expectedOutcome?: string | null;
      notes?: string;
    }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const existing = await prisma.knowledgeRecord.findFirst({
      where: { id: recordId, organizationId: principal.organizationId }
    });
    if (!existing) throw new NotFoundError("Knowledge record not found.");

    const nextVersion = existing.version + 1;
    const updated = await prisma.$transaction(async (tx) => {
      await tx.knowledgeVersion.create({
        data: {
          knowledgeRecordId: existing.id,
          version: existing.version,
          editedById: principal.userId,
          changeSummary: patch.notes || "Edited in Knowledge Review",
          snapshot: existing as unknown as Prisma.InputJsonValue
        }
      });

      return tx.knowledgeRecord.update({
        where: { id: existing.id },
        data: {
          title: patch.title ?? existing.title,
          subtopicLabel: patch.subtopicLabel !== undefined ? patch.subtopicLabel : existing.subtopicLabel,
          topicId: patch.topicId !== undefined ? patch.topicId : existing.topicId,
          explanation: patch.explanation ?? existing.explanation,
          content: patch.content ?? existing.content,
          parameterNames: patch.parameterNames ?? existing.parameterNames,
          parameterValues: (patch.parameterValues ?? existing.parameterValues) as Prisma.InputJsonValue,
          expectedOutcome:
            patch.expectedOutcome !== undefined ? patch.expectedOutcome : existing.expectedOutcome,
          conflictFlag: false,
          uncertainFields: [],
          version: nextVersion
        }
      });
    });
    return updated;
  },

  async reviewDecision(
    principal: AuthPrincipal,
    recordId: string,
    decision: "approved" | "rejected" | "needs_correction",
    notes?: string
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const existing = await prisma.knowledgeRecord.findFirst({
      where: { id: recordId, organizationId: principal.organizationId }
    });
    if (!existing) throw new NotFoundError("Knowledge record not found.");

    const updated = await prisma.$transaction(async (tx) => {
      const rec = await tx.knowledgeRecord.update({
        where: { id: existing.id },
        data: {
          reviewStatus: decision,
          reviewNotes: notes ?? null,
          approvedById: decision === "approved" ? principal.userId : null,
          approvedAt: decision === "approved" ? new Date() : null
        }
      });
      await tx.knowledgeReview.create({
        data: {
          knowledgeRecordId: existing.id,
          reviewerId: principal.userId,
          decision,
          notes: notes ?? null,
          version: existing.version
        }
      });
      return rec;
    });

    // When approved, sync pgvector embedding and approve associated frames for student display
    if (decision === "approved") {
      await this.upsertEmbeddingForRecord(updated.id, "approved").catch(() => undefined);
      await prisma.knowledgeEmbedding.updateMany({
        where: { knowledgeRecordId: updated.id },
        data: { reviewStatus: "approved" }
      });
      const recWithLinks = await prisma.knowledgeRecord.findUnique({
        where: { id: updated.id },
        select: {
          sourceVideoId: true,
          sourceStartMs: true,
          sourceEndMs: true,
          evidence: { select: { extractedFrameId: true } },
          steps: { select: { frameId: true } }
        }
      });
      if (recWithLinks) {
        await frameAccessService.approveFramesForRecords(principal.organizationId, [recWithLinks]);
      }
    } else {
      await prisma.knowledgeEmbedding.updateMany({
        where: { knowledgeRecordId: updated.id },
        data: { reviewStatus: decision }
      });
    }

    return updated;
  },

  async approveAllForVideo(principal: AuthPrincipal, sourceVideoId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const video = await prisma.sourceVideo.findFirst({
      where: { id: sourceVideoId, organizationId: principal.organizationId, deletedAt: null }
    });
    if (!video) throw new NotFoundError("Source video not found.");

    const targets = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        sourceVideoId: video.id,
        reviewStatus: { in: ["pending", "needs_correction"] }
      },
      select: { id: true, version: true }
    });

    if (targets.length === 0) {
      return { sourceVideoId: video.id, approvedCount: 0 };
    }

    const now = new Date();
    const targetIds = targets.map((t) => t.id);

    await prisma.$transaction(async (tx) => {
      await tx.knowledgeRecord.updateMany({
        where: { id: { in: targetIds }, organizationId: principal.organizationId },
        data: {
          reviewStatus: "approved",
          reviewNotes: "Bulk approved for source video",
          approvedById: principal.userId,
          approvedAt: now
        }
      });
      await tx.knowledgeReview.createMany({
        data: targets.map((t) => ({
          knowledgeRecordId: t.id,
          reviewerId: principal.userId,
          decision: "approved",
          notes: "Bulk approved for source video",
          version: t.version
        }))
      });
      await tx.knowledgeEmbedding.updateMany({
        where: { knowledgeRecordId: { in: targetIds } },
        data: { reviewStatus: "approved" }
      });
    });

    for (const t of targets) {
      await this.upsertEmbeddingForRecord(t.id, "approved").catch(() => undefined);
    }
    await prisma.extractedFrame.updateMany({
      where: { organizationId: principal.organizationId, sourceVideoId: video.id },
      data: { isApprovedForStudent: true }
    });

    return { sourceVideoId: video.id, approvedCount: targets.length };
  },

  async upsertEmbeddingForRecord(recordId: string, status: "pending" | "approved") {
    const rec = await prisma.knowledgeRecord.findUnique({ where: { id: recordId } });
    if (!rec) return;
    const text = [
      rec.title,
      rec.subtopicLabel,
      rec.explanation,
      rec.content,
      rec.softwareName,
      rec.toolName,
      rec.parameterNames.join(" ")
    ]
      .filter(Boolean)
      .join(" | ");

    if (!env.ai.openaiApiKey) {
      await prisma.knowledgeEmbedding.upsert({
        where: { knowledgeRecordId: rec.id },
        update: { embeddingText: text, reviewStatus: status },
        create: {
          organizationId: rec.organizationId,
          knowledgeRecordId: rec.id,
          embeddingModel: "fts-only",
          embeddingText: text,
          reviewStatus: status
        }
      });
      return;
    }

    const vector = await aiAdapters.generateEmbedding(text);
    const vecLiteral = `[${vector.join(",")}]`;
    await prisma.$executeRaw`
      INSERT INTO "KnowledgeEmbedding" (id, "organizationId", "knowledgeRecordId", "embeddingModel", "embeddingText", embedding, "reviewStatus", "updatedAt")
      VALUES (gen_random_uuid(), ${rec.organizationId}, ${rec.id}, ${env.ai.openaiEmbeddingModel}, ${text}, ${vecLiteral}::vector, ${status}::"ReviewStatus", NOW())
      ON CONFLICT ("knowledgeRecordId")
      DO UPDATE SET
        "embeddingModel" = EXCLUDED."embeddingModel",
        "embeddingText" = EXCLUDED."embeddingText",
        embedding = EXCLUDED.embedding,
        "reviewStatus" = EXCLUDED."reviewStatus",
        "updatedAt" = NOW()
    `;
  },

  async createManualKnowledge(
    principal: AuthPrincipal,
    input: {
      sourceVideoId: string;
      topicId?: string;
      knowledgeType: string;
      title: string;
      subtopicLabel?: string;
      explanation: string;
      content: string;
    }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const video = await prisma.sourceVideo.findFirst({
      where: { id: input.sourceVideoId, organizationId: principal.organizationId }
    });
    if (!video) throw new BadRequestError("Invalid source video for this organization.");

    return prisma.knowledgeRecord.create({
      data: {
        organizationId: principal.organizationId,
        sourceVideoId: video.id,
        topicId: input.topicId ?? null,
        knowledgeType: input.knowledgeType,
        title: input.title,
        subtopicLabel: input.subtopicLabel ?? null,
        explanation: input.explanation,
        content: input.content,
        extractionModel: "manual_instructor",
        extractionConfidence: 1.0,
        reviewStatus: "pending"
      }
    });
  },

  async mergeRecords(principal: AuthPrincipal, primaryId: string, duplicateId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    if (primaryId === duplicateId) throw new BadRequestError("Cannot merge a record with itself.");
    const [primary, dup] = await Promise.all([
      prisma.knowledgeRecord.findFirst({ where: { id: primaryId, organizationId: principal.organizationId } }),
      prisma.knowledgeRecord.findFirst({ where: { id: duplicateId, organizationId: principal.organizationId } })
    ]);
    if (!primary || !dup) throw new NotFoundError("Knowledge record not found.");

    return prisma.$transaction(async (tx) => {
      const merged = await tx.knowledgeRecord.update({
        where: { id: primary.id },
        data: {
          explanation: `${primary.explanation}\n\n${dup.explanation}`.trim(),
          content: `${primary.content}\n${dup.content}`.trim(),
          tags: Array.from(new Set([...primary.tags, ...dup.tags])),
          version: primary.version + 1
        }
      });
      await tx.knowledgeEvidence.updateMany({
        where: { knowledgeRecordId: dup.id },
        data: { knowledgeRecordId: primary.id }
      });
      await tx.knowledgeRecord.update({
        where: { id: dup.id },
        data: { reviewStatus: "rejected", reviewNotes: `Merged into ${primary.id}` }
      });
      return merged;
    });
  },

  /**
   * Critical Security Boundary: Strictly retrieves ONLY approved knowledge within
   * the authorized organization and topic/lesson scope using pgvector + PostgreSQL FTS.
   */
  async searchApprovedKnowledge(params: {
    organizationId: string;
    topicId: string;
    lessonId?: string | null;
    queryText: string;
    limit?: number;
  }) {
    const limit = params.limit ?? 6;
    const t0 = Date.now();
    let queryVector: number[] | null = null;
    if (env.ai.openaiApiKey) {
      queryVector = await aiAdapters.generateEmbedding(params.queryText).catch(() => null);
    }

    type ScoredRow = { id: string; score: number };
    let scored: ScoredRow[];

    if (queryVector && queryVector.length === 1536) {
      const vecLiteral = `[${queryVector.join(",")}]`;
      scored = await prisma.$queryRaw<ScoredRow[]>`
        SELECT
          kr.id,
          (
            0.65 * GREATEST(0, 1 - (ke.embedding <=> ${vecLiteral}::vector)) +
            0.35 * LEAST(1, ts_rank(
              to_tsvector('english', coalesce(kr.title, '') || ' ' || coalesce(kr.explanation, '') || ' ' || coalesce(kr.content, '')),
              plainto_tsquery('english', ${params.queryText})
            ))
          ) AS score
        FROM "KnowledgeRecord" kr
        JOIN "KnowledgeEmbedding" ke ON ke."knowledgeRecordId" = kr.id
        WHERE kr."organizationId" = ${params.organizationId}
          AND (kr."topicId" = ${params.topicId} OR EXISTS (
            SELECT 1 FROM "LessonKnowledgeLink" lkl
            JOIN "Lesson" l ON l.id = lkl."lessonId"
            WHERE lkl."knowledgeRecordId" = kr.id AND l."topicId" = ${params.topicId}
          ))
          AND kr."reviewStatus" = 'approved'::"ReviewStatus"
          AND ke.embedding IS NOT NULL
        ORDER BY score DESC
        LIMIT ${limit}
      `;
    } else {
      scored = await prisma.$queryRaw<ScoredRow[]>`
        SELECT
          kr.id,
          LEAST(1, ts_rank(
            to_tsvector('english', coalesce(kr.title, '') || ' ' || coalesce(kr.explanation, '') || ' ' || coalesce(kr.content, '')),
            plainto_tsquery('english', ${params.queryText})
          ) + CASE WHEN kr.title ILIKE ${"%" + params.queryText + "%"} THEN 0.45 ELSE 0 END) AS score
        FROM "KnowledgeRecord" kr
        WHERE kr."organizationId" = ${params.organizationId}
          AND kr."topicId" = ${params.topicId}
          AND kr."reviewStatus" = 'approved'::"ReviewStatus"
        ORDER BY score DESC
        LIMIT ${limit}
      `;
    }

    const ids = scored.map((r) => r.id);
    const records = ids.length
      ? await prisma.knowledgeRecord.findMany({
          where: { id: { in: ids }, organizationId: params.organizationId, reviewStatus: "approved" },
          include: {
            steps: { orderBy: { stepNumber: "asc" } },
            evidence: true
          }
        })
      : [];

    const byId = new Map(records.map((r) => [r.id, r]));
    const ordered = scored
      .map((s) => ({ record: byId.get(s.id), score: Number(s.score ?? 0) }))
      .filter((item): item is { record: (typeof records)[number]; score: number } => Boolean(item.record));

    return {
      results: ordered,
      latencyMs: Date.now() - t0,
      topScore: ordered[0]?.score ?? 0
    };
  }
};
