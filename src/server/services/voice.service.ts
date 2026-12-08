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
      take: 15,
      select: { title: true, toolName: true }
    });
    const keyTerms = approvedRecords
      .flatMap((r) => [r.title, r.toolName].filter((v): v is string => Boolean(v)))
      .slice(0, 20);

    const topicTitle = voiceSession.tutorSession.topic.title;
    const topicSubject = voiceSession.tutorSession.topic.subject;

    const instructions = `You are TRI Tutor, a strictly grounded AI tutor teaching ONLY the topic "${topicTitle}" (${topicSubject}) in language "${voiceSession.language}".
Approved course concepts: ${keyTerms.join(", ") || topicTitle}.
CRITICAL RULES:
1. NEVER answer from general knowledge or suggest unrelated topics. Stay strictly within "${topicTitle}".
2. For EVERY student utterance, call query_approved_knowledge_and_board IMMEDIATELY before speaking. If a word looks like an obvious speech-to-text typo (e.g. "jhx" during a React lesson), pass the intended term (e.g. "JSX") in studentQuery.
3. Wait for the tool output (which updates the student's whiteboard first), and speak ONLY the grounded explanation from groundedAnswer naturally and concisely.
4. Stop immediately if the student interrupts.`;

    const transcriptionPrompt = `Educational tutoring session about ${topicTitle} (${topicSubject}). Technical vocabulary: ${keyTerms.join(", ")}.`;

    const creds = await aiAdapters.mintRealtimeVoiceCredentials({
      voiceName: voiceSession.voiceName,
      language: voiceSession.language,
      instructions,
      transcriptionPrompt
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
