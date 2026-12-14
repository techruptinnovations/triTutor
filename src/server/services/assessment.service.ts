import { prisma } from "@/lib/db";
import { aiAdapters } from "@/server/aiAdapters";
import { AuthPrincipal } from "@/server/auth";
import { NotFoundError } from "@/server/errors";

export type ChapterActivityType =
  | "mcq_quiz"
  | "scenario_check"
  | "step_order"
  | "diagnostic_mcq";

const ACTIVITY_ROTATION: ChapterActivityType[] = [
  "mcq_quiz",
  "scenario_check",
  "step_order",
  "diagnostic_mcq"
];

export interface TopicChapterSummary<T extends { id: string; title: string } = { id: string; title: string }> {
  chapterNumber: number;
  chapterTitle: string;
  activityType: ChapterActivityType;
  records: T[];
  knowledgeRecordIds: string[];
}

/** Partitions ordered approved knowledge records into structured chapters with distinct activity styles. */
export function groupTopicChapters<T extends { id: string; title: string }>(
  records: T[],
  maxChapters = 4
): Array<TopicChapterSummary<T>> {
  if (records.length === 0) return [];
  const targetCount = Math.min(maxChapters, records.length);
  const chapters: Array<TopicChapterSummary<T>> = [];

  for (let i = 0; i < targetCount; i++) {
    const start = Math.floor((i * records.length) / targetCount);
    const end = Math.floor(((i + 1) * records.length) / targetCount);
    const slice = records.slice(start, end);
    if (slice.length === 0) continue;
    chapters.push({
      chapterNumber: chapters.length + 1,
      chapterTitle: slice[0].title,
      activityType: ACTIVITY_ROTATION[chapters.length % ACTIVITY_ROTATION.length],
      records: slice,
      knowledgeRecordIds: slice.map((r) => r.id)
    });
  }
  return chapters;
}

export interface GeneratedQuestionDraft {
  knowledgeRecordId: string;
  objectiveLabel: string;
  questionType: "mcq" | "short_answer";
  prompt: string;
  options: string[];
  expectedAnswer: string;
  rubric: { requiredTerms: string[] };
  hint: string;
  sequenceOrder: number;
}

export function buildGroundedQuizQuestions(
  records: Array<{
    id: string;
    title: string;
    explanation: string;
    content: string;
    parameterNames: string[];
    tags: string[];
  }>
): GeneratedQuestionDraft[] {
  const drafts: GeneratedQuestionDraft[] = [];
  const explanations = records.map((r) => r.explanation.trim()).filter(Boolean);

  records.slice(0, 4).forEach((kr, i) => {
    const distractors = explanations
      .filter((exp) => exp !== kr.explanation.trim())
      .slice(0, 3);

    if (distractors.length >= 2 && i < 3) {
      const rawOptions = [kr.explanation.trim(), ...distractors];
      // Rotate deterministically based on question index so correct answer isn't always first
      const shift = (i + 1) % rawOptions.length;
      const options = [...rawOptions.slice(shift), ...rawOptions.slice(0, shift)];

      drafts.push({
        knowledgeRecordId: kr.id,
        objectiveLabel: kr.title,
        questionType: "mcq",
        prompt: `Which explanation accurately describes "${kr.title}"?`,
        options,
        expectedAnswer: kr.explanation.trim(),
        rubric: { requiredTerms: [] },
        hint: `Focus on the core purpose of ${kr.title}.`,
        sequenceOrder: i + 1
      });
    } else {
      drafts.push({
        knowledgeRecordId: kr.id,
        objectiveLabel: kr.title,
        questionType: "short_answer",
        prompt: `In your own words based on this lesson, explain "${kr.title}"${
          kr.parameterNames.length ? ` (including key parameter ${kr.parameterNames[0]})` : ""
        }.`,
        options: [],
        expectedAnswer: kr.content,
        rubric: { requiredTerms: [...kr.parameterNames, ...kr.tags.slice(0, 2)] },
        hint: kr.explanation.slice(0, 140),
        sequenceOrder: i + 1
      });
    }
  });

  return drafts;
}

export const assessmentService = {
  async startForLesson(principal: AuthPrincipal, lessonId: string, sessionId?: string) {
    const lesson = await prisma.lesson.findFirst({
      where: { id: lessonId, organizationId: principal.organizationId, isPublished: true },
      include: {
        exercises: { orderBy: { sequenceOrder: "asc" } },
        assessments: {
          orderBy: { createdAt: "desc" },
          include: { questions: { orderBy: { sequenceOrder: "asc" } } }
        }
      }
    });
    if (!lesson) throw new NotFoundError("Published lesson not found.");

    let assessment = lesson.assessments[0];
    const hasMcq = assessment?.questions.some((q) => q.questionType === "mcq") ?? false;
    if (!assessment || (lesson.exercises.length === 0 && !hasMcq)) {
      const approvedKnowledge = await prisma.knowledgeRecord.findMany({
        where: {
          organizationId: principal.organizationId,
          reviewStatus: "approved",
          OR: [
            { topicId: lesson.topicId },
            { lessonLinks: { some: { lessonId: lesson.id } } }
          ]
        },
        orderBy: { sourceStartMs: "asc" },
        take: 5
      });

      const generatedQuestions =
        lesson.exercises.length > 0
          ? lesson.exercises.map((ex, i) => ({
              knowledgeRecordId: ex.knowledgeRecordId,
              objectiveLabel: null as string | null,
              questionType: ex.questionType,
              prompt: ex.prompt,
              options: ex.options as any,
              expectedAnswer: ex.expectedAnswer,
              rubric: ex.rubric as any,
              hint: ex.hint,
              sequenceOrder: i + 1
            }))
          : buildGroundedQuizQuestions(approvedKnowledge);

      if (generatedQuestions.length > 0 || !assessment) {
        assessment = await prisma.assessment.create({
          data: {
            organizationId: principal.organizationId,
            lessonId: lesson.id,
            title: `${lesson.title} — Quiz & Check`,
            passingScore: 70,
            questions: {
              create: generatedQuestions
            }
          },
          include: { questions: { orderBy: { sequenceOrder: "asc" } } }
        });
      }
    }

    const attempt = await prisma.assessmentAttempt.create({
      data: {
        assessmentId: assessment.id,
        studentId: principal.userId,
        sessionId: sessionId ?? null
      }
    });

    return {
      attempt,
      assessment: {
        id: assessment.id,
        title: assessment.title,
        passingScore: assessment.passingScore,
        questions: assessment.questions.map((q) => ({
          id: q.id,
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options,
          sequenceOrder: q.sequenceOrder,
          hint: q.hint
        }))
      }
    };
  },

  async answerQuestion(
    principal: AuthPrincipal,
    attemptId: string,
    input: { questionId: string; response: string }
  ) {
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, studentId: principal.userId },
      include: { assessment: { include: { questions: true } } }
    });
    if (!attempt) throw new NotFoundError("Assessment attempt not found.");

    const q = attempt.assessment.questions.find((item) => item.id === input.questionId);
    if (!q) throw new NotFoundError("Question not found in assessment.");

    // Evaluate against approved knowledge terms & expected answer (never hallucinate rubric)
    const studentNorm = input.response.trim().toLowerCase();
    const expectedNorm = q.expectedAnswer.trim().toLowerCase();
    const rubricTerms =
      ((q.rubric as { requiredTerms?: string[] } | null)?.requiredTerms ?? [])
        .map((t) => t.toLowerCase())
        .filter((t) => t.length > 2);

    let isCorrect = false;
    let score = 0;

    if (q.questionType === "mcq") {
      isCorrect = studentNorm === expectedNorm;
      score = isCorrect ? 100 : 0;
    } else if (q.questionType === "step_order") {
      const expectedSteps = expectedNorm.split("||").map((s) => s.trim()).filter(Boolean);
      const studentSteps = studentNorm.split("||").map((s) => s.trim()).filter(Boolean);
      const matches = expectedSteps.filter((st, idx) => studentSteps[idx] === st).length;
      score = expectedSteps.length > 0 ? Math.round((matches / expectedSteps.length) * 100) : 0;
      isCorrect = expectedSteps.length > 0 && matches === expectedSteps.length;
    } else {
      const keywords = Array.from(
        new Set([
          ...rubricTerms,
          ...expectedNorm
            .split(/[^a-z0-9]+/)
            .filter((w) => w.length >= 4)
            .slice(0, 6)
        ])
      );
      const hits = keywords.filter((kw) => studentNorm.includes(kw));
      const ratio = keywords.length > 0 ? hits.length / Math.min(keywords.length, 4) : studentNorm.length > 10 ? 1 : 0;
      score = Math.min(100, Math.round(ratio * 100));
      isCorrect = score >= 60;
    }

    const linkedKnowledge = q.knowledgeRecordId
      ? await prisma.knowledgeRecord.findUnique({
          where: { id: q.knowledgeRecordId },
          select: { title: true, explanation: true }
        })
      : null;

    // Never reveal the direct answer on an incorrect attempt; give a conceptual nudge so voice tutor can explain
    const feedback = isCorrect
      ? "Correct! Great understanding of this concept."
      : "Not quite right yet — listen to the tutor's explanation and try another answer!";

    const saved = await prisma.assessmentAnswer.upsert({
      where: { attemptId_questionId: { attemptId: attempt.id, questionId: q.id } },
      update: {
        studentResponse: input.response,
        isCorrect,
        score,
        citedKnowledgeIds: q.knowledgeRecordId ? [q.knowledgeRecordId] : []
      },
      create: {
        attemptId: attempt.id,
        questionId: q.id,
        studentResponse: input.response,
        isCorrect,
        score,
        citedKnowledgeIds: q.knowledgeRecordId ? [q.knowledgeRecordId] : []
      }
    });

    await prisma.assessmentFeedback.create({
      data: {
        attemptId: attempt.id,
        questionId: q.id,
        feedback,
        hint: !isCorrect ? q.hint : null
      }
    });

    return {
      answer: saved,
      feedback,
      hint: !isCorrect ? q.hint : null,
      conceptContext: {
        title: linkedKnowledge?.title || q.objectiveLabel || "Lesson Concept",
        explanation: linkedKnowledge?.explanation || q.hint || ""
      }
    };
  },

  async startChapterActivity(
    principal: AuthPrincipal,
    sessionId: string,
    input: {
      chapterNumber?: number;
      chapterTitle?: string;
      knowledgeRecordIds?: string[];
      activityType?: ChapterActivityType;
    }
  ) {
    const session = await prisma.tutorSession.findFirst({
      where: {
        id: sessionId,
        organizationId: principal.organizationId,
        studentId: principal.userId
      },
      include: {
        topic: {
          include: {
            lessons: { where: { isPublished: true }, orderBy: { sequenceOrder: "asc" } }
          }
        }
      }
    });
    if (!session) throw new NotFoundError("Tutoring session not found.");

    const lessonId = session.lessonId ?? session.topic.lessons[0]?.id;
    if (!lessonId) throw new NotFoundError("No published lesson found for this topic.");

    const allApproved = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        reviewStatus: "approved",
        OR: [
          { topicId: session.topicId },
          { lessonLinks: { some: { lesson: { topicId: session.topicId } } } }
        ]
      },
      orderBy: [{ sourceStartMs: "asc" }, { createdAt: "asc" }],
      include: { steps: { orderBy: { stepNumber: "asc" } } }
    });

    const chapters = groupTopicChapters(allApproved);
    const totalChapters = Math.max(1, chapters.length);

    const existingAttemptsCount = await prisma.assessmentAttempt.count({
      where: { sessionId: session.id, studentId: principal.userId, status: "graded" }
    });

    const requestedNum = input.chapterNumber ?? existingAttemptsCount + 1;
    const clampedNum = Math.min(totalChapters, Math.max(1, requestedNum));
    const matchedChapter =
      chapters.find((c) => c.chapterNumber === clampedNum) ??
      chapters[0];

    let targetRecords =
      input.knowledgeRecordIds && input.knowledgeRecordIds.length > 0
        ? allApproved.filter((r) => input.knowledgeRecordIds!.includes(r.id))
        : [];
    if (targetRecords.length === 0 && matchedChapter) {
      targetRecords = matchedChapter.records;
    }
    if (targetRecords.length === 0) {
      targetRecords = allApproved.slice(0, 3);
    }

    const chapterTitle =
      input.chapterTitle?.trim() ||
      matchedChapter?.chapterTitle ||
      targetRecords[0]?.title ||
      session.topic.title;
    const activityType: ChapterActivityType =
      input.activityType ??
      matchedChapter?.activityType ??
      ACTIVITY_ROTATION[(clampedNum - 1) % ACTIVITY_ROTATION.length];

    // Generate varied AI-crafted chapter questions grounded strictly in targetRecords, with deterministic fallback
    const aiQuestions =
      targetRecords.length > 0
        ? await aiAdapters.generateChapterActivityQuestions({
            topicTitle: session.topic.title,
            chapterNumber: clampedNum,
            chapterTitle,
            activityType,
            language: session.language,
            chapterRecords: targetRecords
          })
        : [];

    const fallbackRecords =
      targetRecords.length >= 3
        ? targetRecords
        : [
            ...targetRecords,
            ...allApproved.filter((r) => !targetRecords.some((tr) => tr.id === r.id))
          ].slice(0, 4);

    const questionCreates =
      aiQuestions.length > 0
        ? aiQuestions.map((q, idx) => ({
            knowledgeRecordId: q.knowledgeRecordId,
            objectiveLabel: q.objectiveLabel,
            questionType: q.questionType,
            prompt: q.prompt,
            options: q.options as any,
            expectedAnswer: q.expectedAnswer,
            rubric: { requiredTerms: [] } as any,
            hint: q.hint,
            sequenceOrder: idx + 1
          }))
        : buildGroundedQuizQuestions(fallbackRecords).map((q, idx) => ({
            knowledgeRecordId: q.knowledgeRecordId,
            objectiveLabel: q.objectiveLabel,
            questionType: q.questionType,
            prompt: q.prompt,
            options: q.options as any,
            expectedAnswer: q.expectedAnswer,
            rubric: q.rubric as any,
            hint: q.hint,
            sequenceOrder: idx + 1
          }));

    const assessment = await prisma.assessment.create({
      data: {
        organizationId: principal.organizationId,
        lessonId,
        title: `Chapter ${clampedNum}: ${chapterTitle}`,
        passingScore: 70,
        questions: {
          create: questionCreates
        }
      },
      include: { questions: { orderBy: { sequenceOrder: "asc" } } }
    });

    const attempt = await prisma.assessmentAttempt.create({
      data: {
        assessmentId: assessment.id,
        studentId: principal.userId,
        sessionId: session.id
      }
    });

    const nextChapterObj = chapters.find((c) => c.chapterNumber === clampedNum + 1) ?? null;

    return {
      attempt,
      chapterNumber: clampedNum,
      totalChapters,
      chapterTitle,
      activityType,
      nextChapter: nextChapterObj
        ? {
            chapterNumber: nextChapterObj.chapterNumber,
            chapterTitle: nextChapterObj.chapterTitle,
            activityType: nextChapterObj.activityType
          }
        : null,
      assessment: {
        id: assessment.id,
        title: assessment.title,
        passingScore: assessment.passingScore,
        questions: assessment.questions.map((q) => ({
          id: q.id,
          questionType: q.questionType,
          prompt: q.prompt,
          options: q.options,
          sequenceOrder: q.sequenceOrder,
          hint: q.hint
        }))
      }
    };
  },

  async submitAttempt(principal: AuthPrincipal, attemptId: string) {
    const attempt = await prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, studentId: principal.userId },
      include: {
        assessment: { include: { lesson: true, questions: true } },
        answers: true,
        feedback: true
      }
    });
    if (!attempt) throw new NotFoundError("Assessment attempt not found.");

    const qCount = Math.max(attempt.assessment.questions.length, 1);
    const totalScore = attempt.answers.reduce((acc, a) => acc + a.score, 0);
    const avgScore = Math.round(totalScore / qCount);
    const passed = avgScore >= attempt.assessment.passingScore;
    const correctCount = attempt.answers.filter((a) => a.isCorrect).length;

    const updated = await prisma.assessmentAttempt.update({
      where: { id: attempt.id },
      data: { status: "graded", score: avgScore, passed, submittedAt: new Date() }
    });

    let sessionSummary: {
      completedQuizzes: number;
      totalChapters: number;
      averageScore: number;
      allChaptersCompleted: boolean;
      chapterScores: Array<{ title: string; score: number; passed: boolean }>;
    } | null = null;

    if (attempt.sessionId) {
      const [sessionAttempts, approvedForTopic] = await Promise.all([
        prisma.assessmentAttempt.findMany({
          where: { sessionId: attempt.sessionId, studentId: principal.userId, status: "graded" },
          orderBy: { startedAt: "asc" },
          include: { assessment: { select: { title: true } } }
        }),
        prisma.knowledgeRecord.findMany({
          where: {
            organizationId: principal.organizationId,
            reviewStatus: "approved",
            OR: [
              { topicId: attempt.assessment.lesson.topicId },
              { lessonLinks: { some: { lessonId: attempt.assessment.lessonId } } }
            ]
          },
          orderBy: [{ sourceStartMs: "asc" }, { createdAt: "asc" }],
          select: { id: true, title: true }
        })
      ]);

      const totalChapters = Math.max(1, groupTopicChapters(approvedForTopic).length);
      const chapterScores = sessionAttempts.map((a) => ({
        title: a.assessment.title,
        score: a.score ?? 0,
        passed: Boolean(a.passed)
      }));
      const avgAll =
        chapterScores.length > 0
          ? Math.round(chapterScores.reduce((acc, c) => acc + c.score, 0) / chapterScores.length)
          : avgScore;

      sessionSummary = {
        completedQuizzes: chapterScores.length,
        totalChapters,
        averageScore: avgAll,
        allChaptersCompleted: chapterScores.length >= totalChapters,
        chapterScores
      };
    }

    if (passed && (!sessionSummary || sessionSummary.allChaptersCompleted)) {
      await prisma.studentProgress.upsert({
        where: {
          userId_lessonId: {
            userId: principal.userId,
            lessonId: attempt.assessment.lessonId
          }
        },
        update: { status: "completed", percentComplete: 100, completedAt: new Date() },
        create: {
          organizationId: principal.organizationId,
          userId: principal.userId,
          topicId: attempt.assessment.lesson.topicId,
          lessonId: attempt.assessment.lessonId,
          status: "completed",
          percentComplete: 100,
          currentPhase: "recap",
          currentStep: 7,
          completedAt: new Date()
        }
      });
    }

    return {
      attempt: updated,
      correctCount,
      totalQuestions: qCount,
      answers: attempt.answers,
      feedback: attempt.feedback,
      sessionSummary
    };
  }
};
