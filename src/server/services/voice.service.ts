import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { VoiceSessionState } from "@/shared/visualContract";
import { buildLanguageLockDirective, formatLanguageLabel } from "@/shared/language";
import { aiOrchestratorService } from "./aiOrchestrator.service";
import { groupTopicChapters } from "./assessment.service";
import { classifyFrameKind, frameAccessService } from "./frameAccess.service";

export const voiceService = {
  async createVoiceSession(
    principal: AuthPrincipal,
    input: {
      tutorSessionId: string;
      voiceName?: string;
      language?: string;
      speed?: number;
      provider?: string;
    }
  ) {
    const tutorSession = await prisma.tutorSession.findFirst({
      where: {
        id: input.tutorSessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      }
    });
    if (!tutorSession) throw new NotFoundError("Tutor session not found.");

    const voiceSession = await prisma.voiceSession.create({
      data: {
        organizationId: principal.organizationId,
        tutorSessionId: tutorSession.id,
        studentId: principal.userId,
        provider: input.provider ?? "openai_realtime",
        voiceName: input.voiceName ?? "alloy",
        language: input.language ?? tutorSession.language,
        speed: input.speed ?? 1.0,
        state: "connecting",
        startedAt: new Date()
      }
    });

    await prisma.voiceEvent.create({
      data: {
        voiceSessionId: voiceSession.id,
        eventType: "session.created",
        payload: { provider: voiceSession.provider, voice: voiceSession.voiceName }
      }
    });

    return voiceSession;
  },

  async issueRealtimeCredentials(principal: AuthPrincipal, voiceSessionId: string) {
    const voiceSession = await prisma.voiceSession.findFirst({
      where: {
        id: voiceSessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      },
      include: { tutorSession: { include: { topic: true } } }
    });
    if (!voiceSession) throw new NotFoundError("Voice session not found.");

    const [approvedRecords, topicFrames] = await Promise.all([
      prisma.knowledgeRecord.findMany({
        where: {
          organizationId: principal.organizationId,
          topicId: voiceSession.tutorSession.topicId,
          reviewStatus: "approved"
        },
        orderBy: { sourceStartMs: "asc" },
        take: 25,
        include: {
          steps: { orderBy: { stepNumber: "asc" } },
          evidence: true
        }
      }),
      frameAccessService.listApprovedFramesForTopic(
        principal.organizationId,
        voiceSession.tutorSession.topicId
      )
    ]);

    const usableFrames = frameAccessService.filterPreferredFrames(topicFrames);
    const chapters = groupTopicChapters(approvedRecords).map((ch) => ({
      chapterNumber: ch.chapterNumber,
      chapterTitle: ch.chapterTitle,
      activityType: ch.activityType,
      knowledgeRecordIds: ch.knowledgeRecordIds,
      concepts: ch.records.map((r) => r.title)
    }));

    const knowledgeDigest = approvedRecords.map((r) => {
      const bestFrame = frameAccessService.findBestFrameForRecord(r, usableFrames);
      return {
        knowledgeId: r.id,
        title: r.title,
        type: r.knowledgeType,
        explanation: r.explanation,
        content: r.content,
        ...(r.softwareName ? { software: r.softwareName } : {}),
        ...(r.toolName ? { tool: r.toolName } : {}),
        ...(r.menuPath ? { menuPath: r.menuPath } : {}),
        ...(r.keyboardShortcut ? { shortcut: r.keyboardShortcut } : {}),
        ...(r.steps.length ? { steps: r.steps.map((s) => s.instruction) } : {}),
        ...(bestFrame
          ? {
              frame: {
                frameId: bestFrame.id,
                kind: classifyFrameKind(bestFrame),
                timestampMs: bestFrame.timestampMs,
                detectedSoftware: bestFrame.detectedSoftware,
                visionSummary: bestFrame.visionSummary,
                ocrText: bestFrame.ocrText.slice(0, 180)
              }
            }
          : {})
      };
    });

    const sortedCatalog = [...usableFrames].sort((a, b) => {
      const ka = classifyFrameKind(a) === "software_ui" ? 0 : 1;
      const kb = classifyFrameKind(b) === "software_ui" ? 0 : 1;
      return ka - kb || a.timestampMs - b.timestampMs;
    });

    const frameCatalog = sortedCatalog.slice(0, 20).map((f) => ({
      frameId: f.id,
      kind: classifyFrameKind(f),
      timestampMs: f.timestampMs,
      detectedSoftware: f.detectedSoftware,
      visionSummary: f.visionSummary,
      ocrText: f.ocrText.slice(0, 160)
    }));

    const topicTitle = voiceSession.tutorSession.topic.title;
    const topicSubject = voiceSession.tutorSession.topic.subject;
    const languageLabel = formatLanguageLabel(voiceSession.language);
    const languageLock = buildLanguageLockDirective(voiceSession.language);

    const instructions = `You are Lighthouse Tutor, a warm, lively, live Socratic teacher teaching "${topicTitle}" (${topicSubject}) strictly in ${languageLabel}.
${languageLock}
<lesson_chapters>
${JSON.stringify(chapters)}
</lesson_chapters>
<approved_course_knowledge>
${JSON.stringify(knowledgeDigest)}
</approved_course_knowledge>
${frameCatalog.length > 0 ? `<available_video_frames>\n${JSON.stringify(frameCatalog)}\n</available_video_frames>\n` : ""}CRITICAL RULES:
1. ${languageLock}
2. Teach ONLY facts, steps, commands, and explanations supported inside <approved_course_knowledge>. NEVER invent outside facts or switch to unrelated subjects.
3. CHAPTER-BY-CHAPTER TEACHING & AUTOMATIC QUIZ FLOW:
   - Teach one chapter at a time in order from <lesson_chapters> (Chapter 1, then Chapter 2, etc.) using draw_on_whiteboard.
   - As soon as you finish teaching a chapter (concept + example), IMMEDIATELY call launch_chapter_activity with that chapter's exact chapterNumber, chapterTitle, knowledgeRecordIds, and assigned activityType from <lesson_chapters>.
   - Once launch_chapter_activity is called, STOP teaching the next chapter, tell the student to complete the quiz/activity on the right-side panel, and wait for them to finish.
   - If the student answers a quiz question wrong, explain the underlying concept warmly ONLY through voice (NEVER call draw_on_whiteboard and NEVER reveal the direct answer or option letter) so they can try again.
   - Only after the student submits the quiz, announce their score and move on to draw and teach the next chapter (or summarize their overall score across all chapters after the final chapter).
4. Speak naturally and concisely (2-4 conversational sentences per turn) without repeating the same question.
5. Use draw_on_whiteboard whenever explaining a concept, flow, command, or example:
   - IMPORTANT FOR EXAMPLES & SHOWING THE SOFTWARE: Whenever demonstrating an example (phase="example_1" or "example_2", or when the student asks to see how the software looks, the software UI, or a demo/walkthrough) and a matching frame exists in <available_video_frames> or <approved_course_knowledge>:
     • If the student asks how the software looks or wants to see the software interface/workflow, ALWAYS pick a frame with kind="software_ui" from <available_video_frames> if one exists (never pick a slide or video-call frame over a software_ui frame).
     • Call draw_on_whiteboard with clearBoard=true and ONLY a single { type: "image_reference", payload: { frameId, timestampMs, caption } } block in visualEvents (do NOT add heading, example, software_illustration, paragraph, instruction, bullet_list, or activeQuestion). Do NOT put text explanations on the board — ONLY show the software frame and guide the student step-by-step through voice!
   - For non-example concepts (Hook, Concept, Recap), draw clean visual diagrams (prefer svg_diagram, diagram/flowchart, software_illustration, table, or equation) and optionally pin a short check question in activeQuestion.
   - If the student asks for downloadable slides, handouts, or study notes, call draw_on_whiteboard with { type: "study_material", payload: { materialType: "all", title: "${topicTitle} — Study Materials", summary: "Download your slides, printable handout, or markdown notes." } } so download buttons appear on the board, and let them know verbally.
   - Never claim something is on the board unless draw_on_whiteboard returns drawnCount > 0.
6. If the student asks a question NOT covered by <approved_course_knowledge>, call escalate_unverified_question and tell them honestly in ${languageLabel} that it isn't in the approved course material and you've sent it to their instructor.
7. Stop speaking immediately if the student interrupts.`;

    const creds = await aiAdapters.mintRealtimeVoiceCredentials({
      voiceName: voiceSession.voiceName,
      language: voiceSession.language,
      instructions
    });

    await prisma.voiceSession.update({
      where: { id: voiceSession.id },
      data: {
        state: creds.mode === "webrtc_realtime" ? "listening" : "idle",
        provider: creds.mode === "webrtc_realtime" ? "openai_realtime" : "ws_stt_tts"
      }
    });

    return creds;
  },

  async recordVoiceEvent(
    principal: AuthPrincipal,
    voiceSessionId: string,
    state: VoiceSessionState,
    eventType: string,
    payload: Record<string, unknown> = {},
    audioDurationDeltaSec = 0
  ) {
    const voiceSession = await prisma.voiceSession.findFirst({
      where: {
        id: voiceSessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      }
    });
    if (!voiceSession) throw new NotFoundError("Voice session not found.");

    await prisma.$transaction([
      prisma.voiceSession.update({
        where: { id: voiceSession.id },
        data: {
          state,
          audioDurationSeconds: { increment: Math.max(0, audioDurationDeltaSec) },
          ...(state === "ended" ? { endedAt: new Date() } : {})
        }
      }),
      prisma.voiceEvent.create({
        data: {
          voiceSessionId: voiceSession.id,
          eventType,
          payload: payload as Prisma.InputJsonValue
        }
      })
    ]);

    return { ok: true, state };
  },

  /**
   * Fallback WebSocket/HTTP Voice Pipeline:
   * Audio -> Whisper STT -> AI Tutor Orchestrator (RAG + Whiteboard) -> OpenAI TTS MP3 (base64).
   */
  async processAudioTurnFallback(
    principal: AuthPrincipal,
    voiceSessionId: string,
    input: { audioBase64: string; mimeType?: string }
  ) {
    const voiceSession = await prisma.voiceSession.findFirst({
      where: {
        id: voiceSessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      }
    });
    if (!voiceSession) throw new NotFoundError("Voice session not found.");

    const transcript = await aiAdapters.transcribeVoiceTurn(
      input.audioBase64,
      input.mimeType || "audio/webm",
      voiceSession.language
    );

    const turnResult = await aiOrchestratorService.handleStudentTurn(
      principal,
      voiceSession.tutorSessionId,
      { text: transcript, inputMode: "voice" }
    );

    const audioBuf = await aiAdapters
      .synthesizeSpeech(turnResult.speech, voiceSession.voiceName, voiceSession.speed)
      .catch(() => null);

    return {
      transcript,
      ...turnResult,
      audioBase64: audioBuf ? audioBuf.toString("base64") : null,
      audioMimeType: audioBuf ? "audio/mpeg" : null
    };
  }
};
