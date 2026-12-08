import { LessonPhase, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal, detectPromptInjection } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { getPrivateStorage } from "@/server/storage";
import { knowledgeService } from "./knowledge.service";
import { whiteboardService } from "./whiteboard.service";

const PHASE_ORDER: LessonPhase[] = [
  "hook",
  "concept",
  "example_1",
  "example_2",
  "practice",
  "misconception",
  "recap"
];

export const aiOrchestratorService = {
  async createSession(
    principal: AuthPrincipal,
    input: {
      topicId: string;
      lessonId?: string;
      mode?: "voice" | "text" | "voice_and_text";
      language?: string;
      pace?: string;
      teachingStyle?: string;
    }
  ) {
    const topic = await prisma.topic.findFirst({
      where: {
        id: input.topicId,
        organizationId: principal.organizationId,
        status: "published"
      },
      include: {
        lessons: {
          where: { isPublished: true },
          orderBy: { sequenceOrder: "asc" },
          include: { outlines: { orderBy: { sequenceOrder: "asc" } } }
        }
      }
    });
    if (!topic) throw new NotFoundError("Published topic not found for your account.");

    const prefs = await prisma.studentPreference.findUnique({
      where: { userId: principal.userId }
    });

    const lesson =
      topic.lessons.find((l) => l.id === input.lessonId) ?? topic.lessons[0] ?? null;

    const totalSteps = Math.max(lesson?.outlines.length ?? 5, 5);

    const session = await prisma.$transaction(async (tx) => {
      const created = await tx.tutorSession.create({
        data: {
          organizationId: principal.organizationId,
          studentId: principal.userId,
          topicId: topic.id,
          lessonId: lesson?.id ?? null,
          mode: input.mode ?? prefs?.interactionMode ?? "voice_and_text",
          language: input.language ?? prefs?.language ?? "en",
          pace: input.pace ?? prefs?.pace ?? "normal",
          teachingStyle: input.teachingStyle ?? prefs?.teachingStyle ?? "balanced",
          status: "active"
        }
      });

      await tx.tutorSessionState.create({
        data: {
          sessionId: created.id,
          currentPhase: "hook",
          currentStep: 1,
          totalSteps
        }
      });

      await tx.whiteboardState.create({
        data: {
          sessionId: created.id,
          lastSequenceNumber: 0,
          snapshot: { blocks: [], highlightedTarget: null }
        }
      });

      return created;
    });

    return this.getSessionDetail(principal, session.id);
  },

  async getSessionDetail(principal: AuthPrincipal, sessionId: string) {
    const session = await prisma.tutorSession.findFirst({
      where: {
        id: sessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      },
      include: {
        topic: { select: { id: true, title: true, subject: true, difficulty: true, learningObjectives: true } },
        lesson: {
          select: {
            id: true,
            title: true,
            outlines: { orderBy: { sequenceOrder: "asc" } },
            objectives: { orderBy: { sequenceOrder: "asc" } }
          }
        },
        state: true,
        messages: { orderBy: { createdAt: "asc" } },
        whiteboardState: true
      }
    });
    if (!session) throw new NotFoundError("Tutoring session not found.");
    return session;
  },

  async startLesson(principal: AuthPrincipal, sessionId: string) {
    const session = await this.getSessionDetail(principal, sessionId);
    if (session.messages.length > 0) {
      return {
        alreadyStarted: true,
        session,
        latestSpeech: session.messages[session.messages.length - 1]?.content ?? "",
        visualEvents: await whiteboardService.getBoardEvents(session.id, 0)
      };
    }

    const approvedRecords = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        topicId: session.topicId,
        reviewStatus: "approved"
      },
      orderBy: { sourceStartMs: "asc" },
      take: 4,
      include: { steps: { orderBy: { stepNumber: "asc" } } }
    });

    const objectives = Array.isArray(session.topic.learningObjectives)
      ? (session.topic.learningObjectives as string[])
      : [];

    const greeting =
      approvedRecords.length > 0
        ? `Hi ${principal.firstName}! Today we are going to master ${session.topic.title}. We will move step by step on the board, starting with ${approvedRecords[0].title}. Have you explored this topic before, or would you like to dive right in?`
        : `Hi ${principal.firstName}! Welcome to ${session.topic.title}. Let's walk through the lesson goals together — ready to begin?`;

    const boardEvents = await whiteboardService.appendEvents(session.id, [
      {
        type: "heading",
        payload: {
          blockId: "lesson-title",
          text: session.topic.title,
          subtitle: `${session.topic.subject} · ${session.topic.difficulty}`
        }
      },
      ...(objectives.length > 0
        ? [
            {
              type: "bullet_list" as const,
              payload: {
                blockId: "lesson-objectives",
                title: "What You Will Learn",
                items: objectives.slice(0, 5)
              }
            }
          ]
        : approvedRecords.length > 0
          ? [
              {
                type: "bullet_list" as const,
                payload: {
                  blockId: "lesson-roadmap",
                  title: "Key Concepts We Will Cover",
                  items: approvedRecords.map((r) => r.title)
                }
              }
            ]
          : []),
      {
        type: "instruction",
        payload: {
          blockId: "current-focus",
          stepNumber: 1,
          text: approvedRecords[0]?.explanation || "Say 'Ready' or ask any question by voice or text."
        }
      }
    ]);

    await prisma.tutorMessage.create({
      data: {
        sessionId: session.id,
        role: "tutor",
        content: greeting,
        evidenceRefs: approvedRecords.map((r) => ({ id: r.id, title: r.title })) as Prisma.InputJsonValue
      }
    });

    if (session.lessonId) {
      await prisma.studentProgress.upsert({
        where: { userId_lessonId: { userId: principal.userId, lessonId: session.lessonId } },
        update: { lastSessionId: session.id, status: "in_progress" },
        create: {
          organizationId: principal.organizationId,
          userId: principal.userId,
          topicId: session.topicId,
          lessonId: session.lessonId,
          status: "in_progress",
          percentComplete: 10,
          currentPhase: "hook",
          currentStep: 1,
          lastSessionId: session.id
        }
      });
    }

    return {
      alreadyStarted: false,
      latestSpeech: greeting,
      visualEvents: boardEvents,
      session: await this.getSessionDetail(principal, session.id)
    };
  },

  async handleStudentTurn(
    principal: AuthPrincipal,
    sessionId: string,
    input: {
      text: string;
      inputMode?: "voice" | "text";
      actionHint?: "repeat" | "simpler" | "practice" | "next";
    }
  ) {
    const t0 = Date.now();
    const session = await this.getSessionDetail(principal, sessionId);
    const cleanText = input.text.trim();

    await prisma.tutorMessage.create({
      data: { sessionId: session.id, role: "student", content: cleanText }
    });

    if (detectPromptInjection(cleanText)) {
      return this.recordAbstentionTurn({
        principal,
        session,
        studentInput: cleanText,
        inputMode: input.inputMode ?? "text",
        intent: "prompt_injection",
        reason: "prompt_injection_guard",
        retrievedIds: [],
        latencyMs: Date.now() - t0
      });
    }

    const { intent, searchQuery } = await aiAdapters.classifyStudentIntent(
      cleanText,
      session.topic.title
    );
    if (intent === "prompt_injection") {
      return this.recordAbstentionTurn({
        principal,
        session,
        studentInput: cleanText,
        inputMode: input.inputMode ?? "text",
        intent,
        reason: "classifier_prompt_injection",
        retrievedIds: [],
        latencyMs: Date.now() - t0
      });
    }

    // Retrieve strictly approved knowledge inside tenant + topic boundary
    const effectiveQuery =
      input.actionHint === "simpler" || intent === "simpler_request"
        ? session.state?.activeKnowledgeIds?.length
          ? session.topic.title
          : searchQuery
        : searchQuery || cleanText;

    const retrieval = await knowledgeService.searchApprovedKnowledge({
      organizationId: principal.organizationId,
      topicId: session.topicId,
      lessonId: session.lessonId,
      queryText: effectiveQuery,
      limit: 5
    });

    await prisma.tutorRetrievalLog.create({
      data: {
        sessionId: session.id,
        organizationId: principal.organizationId,
        topicId: session.topicId,
        query: effectiveQuery,
        retrievedKnowledgeIds: retrieval.results.map((r) => r.record.id),
        topScore: retrieval.topScore,
        sufficient: retrieval.results.length > 0 && retrieval.topScore >= 0.12,
        latencyMs: retrieval.latencyMs
      }
    });

    const isNavigationTurn =
      intent === "greeting" ||
      intent === "continue_lesson" ||
      intent === "simpler_request" ||
      input.actionHint !== undefined;

    if (retrieval.results.length === 0 || (!isNavigationTurn && retrieval.topScore < 0.08)) {
      return this.recordAbstentionTurn({
        principal,
        session,
        studentInput: cleanText,
        inputMode: input.inputMode ?? "text",
        intent,
        reason: "insufficient_approved_evidence",
        retrievedIds: retrieval.results.map((r) => r.record.id),
        latencyMs: Date.now() - t0
      });
    }

    // Determine next teaching state cleanly
    const prevState = session.state!;
    let nextPhase = prevState.currentPhase;
    let nextStep = prevState.currentStep;
    let adaptationLevel = prevState.adaptationLevel;

    if (input.actionHint === "simpler" || intent === "simpler_request") {
      adaptationLevel = "simplified";
    } else if (input.actionHint === "practice") {
      nextPhase = "practice";
    } else if (input.actionHint === "next" || intent === "continue_lesson") {
      nextStep = Math.min(prevState.totalSteps, prevState.currentStep + 1);
      const nextPhaseIdx = Math.min(
        PHASE_ORDER.length - 1,
        Math.floor((nextStep - 1) * (PHASE_ORDER.length / prevState.totalSteps))
      );
      nextPhase = PHASE_ORDER[nextPhaseIdx] ?? prevState.currentPhase;
      adaptationLevel = "standard";
    } else if (prevState.currentPhase === "hook") {
      nextPhase = "concept";
    }

    // Hydrate approved frame references ONLY if explicitly approved by instructor
    const storage = getPrivateStorage();
    const knowledgePayload = await Promise.all(
      retrieval.results.map(async ({ record }) => {
        const frameEv = record.evidence.find((e) => e.extractedFrameId);
        let approvedFrame: {
          id: string;
          timestampMs: number;
          visionSummary: string;
          signedUrl?: string;
        } | null = null;
        if (frameEv?.extractedFrameId) {
          const frame = await prisma.extractedFrame.findFirst({
            where: { id: frameEv.extractedFrameId, isApprovedForStudent: true }
          });
          if (frame) {
            const signed = await storage.createPresignedDownload({
              key: frame.storageKey,
              expiresInSec: 300
            });
            approvedFrame = {
              id: frame.id,
              timestampMs: frame.timestampMs,
              visionSummary: frame.visionSummary,
              signedUrl: signed.url
            };
          }
        }
        return {
          id: record.id,
          knowledgeType: record.knowledgeType,
          title: record.title,
          explanation: record.explanation,
          content: record.content,
          softwareName: record.softwareName,
          toolName: record.toolName,
          menuPath: record.menuPath,
          keyboardShortcut: record.keyboardShortcut,
          parameterValues: record.parameterValues,
          steps: record.steps.map((s) => ({
            stepNumber: s.stepNumber,
            instruction: s.instruction,
            shortcut: s.shortcut
          })),
          approvedFrame
        };
      })
    );

    const teachingResp = await aiAdapters.generateGroundedTutorResponse({
      topicTitle: session.topic.title,
      language: session.language,
      pace: session.pace,
      teachingStyle: adaptationLevel === "simplified" ? "beginner friendly, very simple steps" : session.teachingStyle,
      currentPhase: nextPhase,
      currentStep: nextStep,
      totalSteps: prevState.totalSteps,
      studentInput: cleanText,
      intent,
      conversationHistory: session.messages.map((m) => ({ role: m.role, content: m.content })),
      approvedKnowledge: knowledgePayload
    });

    if (teachingResp.abstained) {
      return this.recordAbstentionTurn({
        principal,
        session,
        studentInput: cleanText,
        inputMode: input.inputMode ?? "text",
        intent,
        reason: teachingResp.abstentionReason || "insufficient_approved_evidence",
        retrievedIds: retrieval.results.map((r) => r.record.id),
        latencyMs: Date.now() - t0
      });
    }

    const boardEvents = await whiteboardService.appendEvents(session.id, teachingResp.visualEvents);
    const turnCount = (await prisma.tutorTurn.count({ where: { sessionId: session.id } })) + 1;

    await prisma.$transaction([
      prisma.tutorSessionState.update({
        where: { sessionId: session.id },
        data: {
          currentPhase: nextPhase,
          currentStep: nextStep,
          adaptationLevel,
          activeKnowledgeIds: retrieval.results.map((r) => r.record.id)
        }
      }),
      prisma.tutorSession.update({
        where: { id: session.id },
        data: { lastActiveAt: new Date() }
      }),
      prisma.tutorMessage.create({
        data: {
          sessionId: session.id,
          role: "tutor",
          content: teachingResp.speech.text,
          evidenceRefs: retrieval.results.map((r) => ({
            id: r.record.id,
            title: r.record.title
          })) as Prisma.InputJsonValue
        }
      }),
      prisma.tutorTurn.create({
        data: {
          sessionId: session.id,
          turnNumber: turnCount,
          studentInput: cleanText,
          inputMode: input.inputMode ?? "text",
          intent,
          sufficientEvidence: true,
          tutorSpeech: teachingResp.speech.text,
          latencyMs: Date.now() - t0
        }
      }),
      prisma.tutorModelUsage.create({
        data: {
          sessionId: session.id,
          organizationId: principal.organizationId,
          taskType: "tutor_turn",
          provider: env.ai.anthropicApiKey ? "anthropic" : "openai",
          model: env.ai.anthropicApiKey
            ? env.ai.anthropicTutorModel
            : env.ai.openaiClassifierModel,
          latencyMs: Date.now() - t0
        }
      })
    ]);

    if (session.lessonId) {
      const pct = Math.min(95, Math.round((nextStep / prevState.totalSteps) * 100));
      await prisma.studentProgress.upsert({
        where: { userId_lessonId: { userId: principal.userId, lessonId: session.lessonId } },
        update: {
          percentComplete: pct,
          currentPhase: nextPhase,
          currentStep: nextStep,
          lastSessionId: session.id
        },
        create: {
          organizationId: principal.organizationId,
          userId: principal.userId,
          topicId: session.topicId,
          lessonId: session.lessonId,
          status: "in_progress",
          percentComplete: pct,
          currentPhase: nextPhase,
          currentStep: nextStep,
          lastSessionId: session.id
        }
      });
    }

    return {
      abstained: false,
      speech: teachingResp.speech.text,
      visualEvents: boardEvents,
      lessonState: { phase: nextPhase, currentStep: nextStep, totalSteps: prevState.totalSteps },
      citedKnowledgeIds: teachingResp.citedKnowledgeIds
    };
  },

  async recordAbstentionTurn(params: {
    principal: AuthPrincipal;
    session: {
      id: string;
      topicId: string;
      state: { currentPhase: string; currentStep: number; totalSteps: number } | null;
    };
    studentInput: string;
    inputMode: "voice" | "text";
    intent: string;
    reason: string;
    retrievedIds: string[];
    latencyMs: number;
  }) {
    const abstentionText =
      "I don't have a verified explanation for that in the instructor-approved material for this topic. I've logged your question so your instructor can review and respond to you.";

    const escalation = await prisma.teacherQuestion.create({
      data: {
        organizationId: params.principal.organizationId,
        studentId: params.principal.userId,
        topicId: params.session.topicId,
        sessionId: params.session.id,
        question: params.studentInput,
        abstentionReason: params.reason,
        retrievedKnowledgeIds: params.retrievedIds,
        status: "open"
      }
    });

    const boardEvents = await whiteboardService.appendEvents(params.session.id, [
      {
        type: "instruction",
        payload: {
          blockId: "escalation-notice",
          text: `Sent to your instructor for verified guidance: "${params.studentInput}"`
        }
      }
    ]);

    await prisma.tutorMessage.create({
      data: {
        sessionId: params.session.id,
        role: "tutor",
        content: abstentionText,
        abstained: true
      }
    });

    const turnCount =
      (await prisma.tutorTurn.count({ where: { sessionId: params.session.id } })) + 1;
    await prisma.tutorTurn.create({
      data: {
        sessionId: params.session.id,
        turnNumber: turnCount,
        studentInput: params.studentInput,
        inputMode: params.inputMode,
        intent: params.intent,
        sufficientEvidence: false,
        tutorSpeech: abstentionText,
        latencyMs: params.latencyMs
      }
    });

    return {
      abstained: true,
      escalationId: escalation.id,
      speech: abstentionText,
      visualEvents: boardEvents,
      lessonState: {
        phase: params.session.state?.currentPhase ?? "concept",
        currentStep: params.session.state?.currentStep ?? 1,
        totalSteps: params.session.state?.totalSteps ?? 5
      },
      citedKnowledgeIds: []
    };
  }
};
