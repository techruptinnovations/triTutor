import { prisma } from "@/lib/db";
import { AuthPrincipal } from "@/server/auth";
import { NotFoundError } from "@/server/errors";

export const assessmentService = {
  async startForLesson(principal: AuthPrincipal, lessonId: string, sessionId?: string) {
    const lesson = await prisma.lesson.findFirst({
      where: { id: lessonId, organizationId: principal.organizationId, isPublished: true },
      include: {
        exercises: { orderBy: { sequenceOrder: "asc" } },
        assessments: { include: { questions: { orderBy: { sequenceOrder: "asc" } } } }
      }
    });
    if (!lesson) throw new NotFoundError("Published lesson not found.");

    let assessment = lesson.assessments[0];
    if (!assessment) {
      const approvedKnowledge = await prisma.knowledgeRecord.findMany({
        where: { organizationId: principal.organizationId, topicId: lesson.topicId, reviewStatus: "approved" },
        take: 4
      });

      assessment = await prisma.assessment.create({
        data: {
          organizationId: principal.organizationId,
          lessonId: lesson.id,
          title: `${lesson.title} — Practice Check`,
          passingScore: 70,
          questions: {
            create:
              lesson.exercises.length > 0
                ? lesson.exercises.map((ex, i) => ({
                    knowledgeRecordId: ex.knowledgeRecordId,
                    questionType: ex.questionType,
                    prompt: ex.prompt,
                    options: ex.options as any,
                    expectedAnswer: ex.expectedAnswer,
                    rubric: ex.rubric as any,
                    hint: ex.hint,
                    sequenceOrder: i + 1
                  }))
                : approvedKnowledge.map((kr, i) => ({
                    knowledgeRecordId: kr.id,
                    objectiveLabel: kr.title,
                    questionType: "short_answer",
                    prompt: `In your own words based on this lesson, explain "${kr.title}"${kr.parameterNames.length ? ` (including key parameter ${kr.parameterNames[0]})` : ""}.`,
                    options: [],
                    expectedAnswer: kr.content,
                    rubric: { requiredTerms: [...kr.parameterNames, ...kr.tags.slice(0, 2)] },
                    hint: kr.explanation.slice(0, 140),
                    sequenceOrder: i + 1
                  }))
          }
        },
        include: { questions: { orderBy: { sequenceOrder: "asc" } } }
      });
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

    const feedback = isCorrect
      ? "Great explanation! That aligns directly with the verified course material."
      : `Not quite yet. Review this key point: ${q.expectedAnswer.slice(0, 220)}`;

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

    return { answer: saved, feedback, hint: !isCorrect ? q.hint : null };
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

    const updated = await prisma.assessmentAttempt.update({
      where: { id: attempt.id },
      data: { status: "graded", score: avgScore, passed, submittedAt: new Date() }
    });

    if (passed) {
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

    return { attempt: updated, answers: attempt.answers, feedback: attempt.feedback };
  }
};
