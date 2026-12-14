import { LessonPhase, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal, detectPromptInjection } from "@/server/auth";
import { NotFoundError } from "@/server/errors";
import { VisualEventInput } from "@/shared/visualContract";
import {
  buildSessionFrameUrl,
  classifyFrameKind,
  frameAccessService
} from "./frameAccess.service";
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

    // Hydrate approved frame references for retrieved records within this topic
    const rawTopicFrames = await frameAccessService.listApprovedFramesForTopic(
      principal.organizationId,
      session.topicId
    );
    const topicFrames = frameAccessService.filterPreferredFrames(rawTopicFrames);
    const frameById = new Map(rawTopicFrames.map((f) => [f.id, f]));

    const knowledgePayload = retrieval.results.map(({ record }) => {
      const matchedFrame = frameAccessService.findBestFrameForRecord(record, topicFrames);
      const approvedFrame = matchedFrame
        ? {
            id: matchedFrame.id,
            timestampMs: matchedFrame.timestampMs,
            detectedSoftware: matchedFrame.detectedSoftware,
            visionSummary: matchedFrame.visionSummary,
            ocrText: matchedFrame.ocrText.slice(0, 240),
            signedUrl: buildSessionFrameUrl(session.id, matchedFrame.id)
          }
        : null;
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
    });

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

    // Authorize & hydrate image_reference blocks, and enforce frame-only board on examples
    const hydratedEvents: VisualEventInput[] = [];
    for (const evt of teachingResp.visualEvents) {
      if (evt.type === "image_reference") {
        const frame = frameById.get(evt.payload.frameId);
        if (!frame) continue;
        hydratedEvents.push({
          type: "image_reference",
          payload: {
            ...evt.payload,
            frameId: frame.id,
            signedUrl: buildSessionFrameUrl(session.id, frame.id),
            timestampMs: frame.timestampMs,
            detectedSoftware: frame.detectedSoftware,
            caption: evt.payload.caption || frame.visionSummary || "Video Software Frame"
          }
        });
      } else if (evt.type === "study_material") {
        hydratedEvents.push({
          type: "study_material",
          payload: {
            ...evt.payload,
            sessionId: session.id,
            topicId: session.topicId
          }
        });
      } else {
        hydratedEvents.push(evt);
      }
    }

    const askedForMaterials = /\b(download|slide|slides|handout|handouts|notes|study\s*guide|cheat\s*sheet)\b/i.test(
      cleanText
    );
    if (askedForMaterials && !hydratedEvents.some((e) => e.type === "study_material")) {
      hydratedEvents.push({
        type: "study_material",
        payload: {
          materialType: /\bslides?\b/i.test(cleanText)
            ? "slides"
            : /\bhandouts?\b/i.test(cleanText)
              ? "handout"
              : /\bnotes?\b/i.test(cleanText)
                ? "notes"
                : "all",
          title: `${session.topic.title} — Study Materials`,
          summary: "Download slides, printable handout, or markdown notes from this lesson.",
          sessionId: session.id,
          topicId: session.topicId
        }
      });
    }

    const isExampleTurn =
      nextPhase === "example_1" ||
      nextPhase === "example_2" ||
      intent === "example_request" ||
      /\b(software|interface|how it looks|look like|show me)\b/i.test(cleanText) ||
      hydratedEvents.some((e) => e.type === "example");

    let finalVisualEvents = hydratedEvents;
    if (isExampleTurn) {
      const frameEvents = hydratedEvents.filter((e) => e.type === "image_reference");
      if (frameEvents.length > 0) {
        finalVisualEvents = [
          { type: "clear_board", payload: { reason: "example_frame" } },
          ...frameEvents
        ];
      } else {
        const matchedForQuery = await frameAccessService.findBestFrameForExampleText(
          principal.organizationId,
          session.topicId,
          cleanText
        );
        const preferredKnowledge =
          knowledgePayload.find(
            (k) =>
              k.approvedFrame &&
              classifyFrameKind({
                visionSummary: k.approvedFrame.visionSummary,
                ocrText: k.approvedFrame.ocrText ?? "",
                detectedSoftware: k.approvedFrame.detectedSoftware ?? null
              }) === "software_ui"
          ) ??
          knowledgePayload.find(
            (k) =>
              k.approvedFrame &&
              (k.knowledgeType === "example" || k.knowledgeType === "workflow")
          ) ??
          knowledgePayload.find((k) => k.approvedFrame);
        const fallbackFrame =
          matchedForQuery && classifyFrameKind(matchedForQuery) === "software_ui"
            ? {
                id: matchedForQuery.id,
                timestampMs: matchedForQuery.timestampMs,
                detectedSoftware: matchedForQuery.detectedSoftware,
                visionSummary: matchedForQuery.visionSummary
              }
            : preferredKnowledge?.approvedFrame ??
              (matchedForQuery
                ? {
                    id: matchedForQuery.id,
                    timestampMs: matchedForQuery.timestampMs,
                    detectedSoftware: matchedForQuery.detectedSoftware,
                    visionSummary: matchedForQuery.visionSummary
                  }
                : null);
        if (fallbackFrame) {
          finalVisualEvents = [
            { type: "clear_board", payload: { reason: "example_frame" } },
            {
              type: "image_reference",
              payload: {
                frameId: fallbackFrame.id,
                signedUrl: buildSessionFrameUrl(session.id, fallbackFrame.id),
                timestampMs: fallbackFrame.timestampMs,
                detectedSoftware: fallbackFrame.detectedSoftware,
                caption:
                  preferredKnowledge?.title ||
                  fallbackFrame.visionSummary ||
                  "Video Software Frame",
                annotations: []
              }
            }
          ];
        }
      }
    }

    const boardEvents = await whiteboardService.appendEvents(session.id, finalVisualEvents);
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
