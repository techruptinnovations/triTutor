import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { VoiceSessionState } from "@/shared/visualContract";
import { aiOrchestratorService } from "./aiOrchestrator.service";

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

    const approvedRecords = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        topicId: voiceSession.tutorSession.topicId,
        reviewStatus: "approved"
      },
      orderBy: { sourceStartMs: "asc" },
      take: 25,
      include: { steps: { orderBy: { stepNumber: "asc" } } }
    });

    const knowledgeDigest = approvedRecords.map((r) => ({
      title: r.title,
      type: r.knowledgeType,
      explanation: r.explanation,
      content: r.content,
      ...(r.toolName ? { tool: r.toolName } : {}),
      ...(r.menuPath ? { menuPath: r.menuPath } : {}),
      ...(r.keyboardShortcut ? { shortcut: r.keyboardShortcut } : {}),
      ...(r.steps.length ? { steps: r.steps.map((s) => s.instruction) } : {})
    }));

    const topicTitle = voiceSession.tutorSession.topic.title;
    const topicSubject = voiceSession.tutorSession.topic.subject;

    const instructions = `You are TRI Tutor, a warm, lively, live Socratic teacher teaching "${topicTitle}" (${topicSubject}) in language "${voiceSession.language}".
<approved_course_knowledge>
${JSON.stringify(knowledgeDigest)}
</approved_course_knowledge>
CRITICAL RULES:
1. Teach ONLY facts, steps, commands, and explanations supported inside <approved_course_knowledge>. NEVER invent outside facts or switch to unrelated subjects.
2. Speak naturally and concisely (2-4 conversational sentences per turn), check understanding, and advance smoothly through Hook -> Concept -> Example -> Practice -> Recap without repeating the same question.
3. Use draw_on_whiteboard whenever explaining a concept, flow, command, or example so the student sees a clean visual diagram (prefer svg_diagram with {title, svgMarkup:'<svg viewBox="0 0 640 280">...</svg>'}, diagram/flowchart with {title, nodes:[{id,label,sublabel}], edges:[{from,to,label}]}, software_illustration with {softwareName, panelName, parameters:[{name,value}], steps:[]}, table, equation, or example) and optionally pin a short check question in activeQuestion. Never claim something is on the board unless draw_on_whiteboard returns drawnCount > 0.
4. If the student asks a question NOT covered by <approved_course_knowledge>, call escalate_unverified_question and tell them honestly that it isn't in the approved course material and you've sent it to their instructor.
5. Stop speaking immediately if the student interrupts.`;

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
