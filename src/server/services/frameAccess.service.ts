import { prisma } from "@/lib/db";

export type FrameKind = "software_ui" | "slide" | "video_call" | "blank";

export interface ApprovedFrameSummary {
  id: string;
  sourceVideoId: string;
  timestampMs: number;
  storageKey: string;
  ocrText: string;
  visionSummary: string;
  detectedSoftware: string | null;
}

interface RecordFrameContext {
  id: string;
  sourceVideoId: string;
  title: string;
  explanation: string;
  content: string;
  knowledgeType: string;
  softwareName: string | null;
  toolName: string | null;
  sourceStartMs: number;
  sourceEndMs: number;
  evidence?: Array<{ extractedFrameId: string | null; startMs: number; endMs: number }>;
  steps?: Array<{ frameId: string | null; startMs: number; endMs: number }>;
}

const VIDEO_CALL_PATTERNS =
  /\[video_call\]|video conferencing|video call|multiple participants|participant gallery|screenstudio|screen studio|\bzoom\b|google meet/i;

const SOFTWARE_UI_PATTERNS =
  /\[software_ui\]|app\.weavy\.ai|node editor|node canvas|live build|workspace|toolbar|inspector|timeline|credits|vs code|code snippet|function\s+\w+\(|blender|compositor|photoshop|illustrator|terminal|browser interface/i;

const SLIDE_PATTERNS =
  /\[slide\]|presentation slide|slide titled|slide or page|pdf page|bullet points|homework/i;

const SOFTWARE_INTENT_TOKENS = new Set([
  "software",
  "interface",
  "looks",
  "look",
  "screen",
  "canvas",
  "weave",
  "weavy",
  "figma",
  "node",
  "nodes",
  "tool",
  "tools",
  "app",
  "workflow",
  "demo",
  "show",
  "ui",
  "editor",
  "panel"
]);

export function classifyFrameKind(
  frame: Pick<ApprovedFrameSummary, "visionSummary" | "ocrText" | "detectedSoftware">
): FrameKind {
  const sum = (frame.visionSummary || "").trim();
  const ocr = (frame.ocrText || "").trim();
  const sw = (frame.detectedSoftware || "").trim();

  if (
    (!sum && !ocr) ||
    /\[transition\]|vision ai key not configured|mostly blank|black screen/i.test(sum)
  ) {
    return "blank";
  }

  if (/^\[video_call\]/i.test(sum) || VIDEO_CALL_PATTERNS.test(`${sw} ${sum}`)) {
    return "video_call";
  }

  if (/^\[software_ui\]/i.test(sum)) {
    return "software_ui";
  }

  if (
    /^\[slide\]/i.test(sum) ||
    (SLIDE_PATTERNS.test(sum) && !/app\.weavy|node editor|code snippet/i.test(`${sum} ${ocr}`))
  ) {
    return "slide";
  }

  const combined = `${sw} ${sum} ${ocr}`;
  if (
    SOFTWARE_UI_PATTERNS.test(combined) ||
    (sw && !/^(preview|figma|screenstudio|zoom|whiteboard)$/i.test(sw))
  ) {
    return "software_ui";
  }

  return "slide";
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
}

function scoreFrameRelevance(
  frame: ApprovedFrameSummary,
  queryTokens: string[],
  targetMidMs?: number
): number {
  const kind = classifyFrameKind(frame);
  if (kind === "video_call") return -100;
  if (kind === "blank") return -50;

  let score = 0;
  const hay = `${frame.detectedSoftware ?? ""} ${frame.visionSummary} ${frame.ocrText}`.toLowerCase();
  for (const tok of queryTokens) {
    if (hay.includes(tok)) score += 2;
  }

  const wantsSoftwareUi = queryTokens.some((t) => SOFTWARE_INTENT_TOKENS.has(t));
  if (kind === "software_ui") {
    score += wantsSoftwareUi ? 30 : 12;
  } else if (kind === "slide") {
    score += 2;
  }

  if (frame.detectedSoftware) score += 1;
  if (frame.ocrText.trim().length > 0) score += 0.5;
  if (targetMidMs !== undefined) {
    const distSec = Math.abs(frame.timestampMs - targetMidMs) / 1000;
    score += Math.max(0, 3 - distSec / 15);
  }
  return score;
}

export function buildSessionFrameUrl(sessionId: string, frameId: string): string {
  return `/api/tutor/sessions/${sessionId}/frames/${frameId}`;
}

export const frameAccessService = {
  /**
   * Removes video-call/participant-gallery and blank frames whenever real software UI or slide frames exist.
   */
  filterPreferredFrames(frames: ApprovedFrameSummary[]): ApprovedFrameSummary[] {
    const clean = frames.filter((f) => {
      const kind = classifyFrameKind(f);
      return kind !== "video_call" && kind !== "blank";
    });
    return clean.length > 0 ? clean : frames.filter((f) => classifyFrameKind(f) !== "blank");
  },

  /**
   * Lists all ExtractedFrames eligible for student display within an organization + topic.
   */
  async listApprovedFramesForTopic(
    organizationId: string,
    topicId: string
  ): Promise<ApprovedFrameSummary[]> {
    const approvedRecords = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId,
        reviewStatus: "approved",
        OR: [{ topicId }, { lessonLinks: { some: { lesson: { topicId } } } }]
      },
      select: {
        id: true,
        sourceVideoId: true,
        sourceStartMs: true,
        sourceEndMs: true,
        evidence: { select: { extractedFrameId: true } },
        steps: { select: { frameId: true } }
      }
    });

    if (approvedRecords.length === 0) return [];

    const videoIds = Array.from(new Set(approvedRecords.map((r) => r.sourceVideoId)));
    const directFrameIds = new Set<string>();
    for (const rec of approvedRecords) {
      for (const ev of rec.evidence) {
        if (ev.extractedFrameId) directFrameIds.add(ev.extractedFrameId);
      }
      for (const st of rec.steps) {
        if (st.frameId) directFrameIds.add(st.frameId);
      }
    }

    const frames = await prisma.extractedFrame.findMany({
      where: {
        organizationId,
        sourceVideoId: { in: videoIds }
      },
      orderBy: [{ sourceVideoId: "asc" }, { timestampMs: "asc" }],
      select: {
        id: true,
        sourceVideoId: true,
        timestampMs: true,
        storageKey: true,
        ocrText: true,
        visionSummary: true,
        detectedSoftware: true,
        isApprovedForStudent: true
      }
    });

    return frames.filter((f) => {
      if (f.isApprovedForStudent || directFrameIds.has(f.id)) return true;
      return approvedRecords.some(
        (rec) =>
          rec.sourceVideoId === f.sourceVideoId &&
          f.timestampMs >= Math.max(0, rec.sourceStartMs - 5000) &&
          f.timestampMs <= rec.sourceEndMs + 5000
      );
    });
  },

  async getAuthorizedFrameForTopic(
    organizationId: string,
    topicId: string,
    frameId: string
  ): Promise<ApprovedFrameSummary | null> {
    const frames = await this.listApprovedFramesForTopic(organizationId, topicId);
    return frames.find((f) => f.id === frameId) ?? null;
  },

  /**
   * Finds the best matching approved software/slide frame for a given KnowledgeRecord,
   * automatically avoiding video-call/participant-gallery or blank frames when better ones exist.
   */
  findBestFrameForRecord(
    record: RecordFrameContext,
    topicFrames: ApprovedFrameSummary[]
  ): ApprovedFrameSummary | null {
    const usable = this.filterPreferredFrames(topicFrames);
    if (usable.length === 0) return null;

    const directIds = new Set<string>();
    for (const ev of record.evidence ?? []) {
      if (ev.extractedFrameId) directIds.add(ev.extractedFrameId);
    }
    for (const st of record.steps ?? []) {
      if (st.frameId) directIds.add(st.frameId);
    }

    const targetMidMs =
      record.sourceEndMs > record.sourceStartMs
        ? Math.round((record.sourceStartMs + record.sourceEndMs) / 2)
        : record.sourceStartMs;

    const queryTokens = tokenize(
      `${record.title} ${record.explanation} ${record.softwareName ?? ""} ${record.toolName ?? ""}`
    );

    const directCandidates = usable.filter((f) => directIds.has(f.id));
    if (directCandidates.length > 0) {
      return [...directCandidates].sort(
        (a, b) =>
          scoreFrameRelevance(b, queryTokens, targetMidMs) -
          scoreFrameRelevance(a, queryTokens, targetMidMs)
      )[0];
    }

    const windowCandidates = usable.filter(
      (f) =>
        f.sourceVideoId === record.sourceVideoId &&
        f.timestampMs >= Math.max(0, record.sourceStartMs - 5000) &&
        f.timestampMs <= record.sourceEndMs + 5000
    );
    if (windowCandidates.length > 0) {
      return [...windowCandidates].sort(
        (a, b) =>
          scoreFrameRelevance(b, queryTokens, targetMidMs) -
          scoreFrameRelevance(a, queryTokens, targetMidMs)
      )[0];
    }

    const sameVideoCandidates = usable.filter((f) => f.sourceVideoId === record.sourceVideoId);
    if (sameVideoCandidates.length > 0) {
      return [...sameVideoCandidates].sort(
        (a, b) =>
          scoreFrameRelevance(b, queryTokens, targetMidMs) -
          scoreFrameRelevance(a, queryTokens, targetMidMs)
      )[0];
    }

    return null;
  },

  /**
   * Matches free-form example text (e.g. from a realtime draw call or student request)
   * against approved knowledge records & frames, strongly preferring actual software UI frames.
   */
  async findBestFrameForExampleText(
    organizationId: string,
    topicId: string,
    exampleText: string
  ): Promise<ApprovedFrameSummary | null> {
    const rawFrames = await this.listApprovedFramesForTopic(organizationId, topicId);
    const usableFrames = this.filterPreferredFrames(rawFrames);
    if (usableFrames.length === 0) return null;

    const queryTokens = tokenize(exampleText);
    const wantsSoftwareUi = queryTokens.some((t) => SOFTWARE_INTENT_TOKENS.has(t));
    const softwareUiFrames = usableFrames.filter((f) => classifyFrameKind(f) === "software_ui");

    if (wantsSoftwareUi && softwareUiFrames.length > 0) {
      const sortedUi = [...softwareUiFrames].sort(
        (a, b) => scoreFrameRelevance(b, queryTokens) - scoreFrameRelevance(a, queryTokens)
      );
      return sortedUi[0];
    }

    if (queryTokens.length === 0) {
      return softwareUiFrames[0] ?? usableFrames[0];
    }

    const approvedRecords = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId,
        reviewStatus: "approved",
        OR: [{ topicId }, { lessonLinks: { some: { lesson: { topicId } } } }]
      },
      include: {
        evidence: { select: { extractedFrameId: true, startMs: true, endMs: true } },
        steps: { select: { frameId: true, startMs: true, endMs: true } }
      }
    });

    let bestRecord: (typeof approvedRecords)[number] | null = null;
    let bestRecScore = 0;

    for (const rec of approvedRecords) {
      const hay = `${rec.title} ${rec.explanation} ${rec.content} ${rec.softwareName ?? ""} ${rec.toolName ?? ""} ${JSON.stringify(rec.examples ?? [])}`.toLowerCase();
      let score = rec.knowledgeType === "example" || rec.knowledgeType === "workflow" ? 1 : 0;
      for (const tok of queryTokens) {
        if (hay.includes(tok)) score += 2;
      }
      if (score > bestRecScore) {
        bestRecScore = score;
        bestRecord = rec;
      }
    }

    if (bestRecord && bestRecScore >= 2) {
      const recFrame = this.findBestFrameForRecord(bestRecord, usableFrames);
      if (recFrame) return recFrame;
    }

    const sortedFrames = [...usableFrames].sort(
      (a, b) => scoreFrameRelevance(b, queryTokens) - scoreFrameRelevance(a, queryTokens)
    );
    return sortedFrames[0] ?? null;
  },

  async approveFramesForRecords(
    organizationId: string,
    records: Array<{
      sourceVideoId: string;
      sourceStartMs: number;
      sourceEndMs: number;
      evidence: Array<{ extractedFrameId: string | null }>;
      steps: Array<{ frameId: string | null }>;
    }>
  ) {
    const directIds = new Set<string>();
    const rangesByVideo = new Map<string, Array<{ start: number; end: number }>>();

    for (const rec of records) {
      for (const ev of rec.evidence) {
        if (ev.extractedFrameId) directIds.add(ev.extractedFrameId);
      }
      for (const st of rec.steps) {
        if (st.frameId) directIds.add(st.frameId);
      }
      const list = rangesByVideo.get(rec.sourceVideoId) ?? [];
      list.push({
        start: Math.max(0, rec.sourceStartMs - 2000),
        end: rec.sourceEndMs + 2000
      });
      rangesByVideo.set(rec.sourceVideoId, list);
    }

    if (directIds.size > 0) {
      await prisma.extractedFrame.updateMany({
        where: { organizationId, id: { in: Array.from(directIds) } },
        data: { isApprovedForStudent: true }
      });
    }

    for (const [sourceVideoId, ranges] of rangesByVideo.entries()) {
      for (const r of ranges) {
        await prisma.extractedFrame.updateMany({
          where: {
            organizationId,
            sourceVideoId,
            timestampMs: { gte: r.start, lte: r.end }
          },
          data: { isApprovedForStudent: true }
        });
      }
    }
  }
};
